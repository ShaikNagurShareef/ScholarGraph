"""Identity, tenancy and RBAC: argon2 passwords, JWT access tokens, hashed workspace API keys."""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .db import ApiKey, Membership, User, Workspace
from .db import session as new_session

ph = PasswordHasher()
ROLE_RANK = {"viewer": 0, "editor": 1, "admin": 2, "owner": 3}


def hash_password(pw: str) -> str:
    return ph.hash(pw)


def verify_password(pw: str, h: str) -> bool:
    try:
        return ph.verify(h, pw)
    except VerifyMismatchError:
        return False


def make_token(user_id: str) -> str:
    s = get_settings()
    exp = datetime.now(timezone.utc) + timedelta(minutes=s.jwt_ttl_minutes)
    return jwt.encode({"sub": user_id, "exp": exp, "typ": "access"}, s.jwt_secret, algorithm="HS256")


def new_api_key() -> tuple[str, str, str]:
    raw = "sg_" + secrets.token_urlsafe(32)
    return raw, raw[:10], hashlib.sha256(raw.encode()).hexdigest()


def get_db():
    db = new_session()
    try:
        yield db
    finally:
        db.close()


@dataclass
class Principal:
    user: User
    api_key_workspace: str | None = None  # API keys are scoped to one workspace


def current_principal(authorization: str | None = Header(None), x_api_key: str | None = Header(None),
                      db: Session = Depends(get_db)) -> Principal:
    token = x_api_key or (authorization.split(" ", 1)[1] if authorization and " " in authorization else None)
    if not token:
        raise HTTPException(401, "missing credentials")
    if token.startswith("sg_"):
        k = db.scalar(select(ApiKey).where(ApiKey.key_hash == hashlib.sha256(token.encode()).hexdigest(),
                                           ApiKey.revoked.is_(False)))
        if not k:
            raise HTTPException(401, "invalid API key")
        return Principal(db.get(User, k.user_id), k.workspace_id)
    try:
        claims = jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError as e:
        raise HTTPException(401, "invalid or expired token") from e
    u = db.get(User, claims["sub"])
    if not u:
        raise HTTPException(401, "unknown user")
    return Principal(u)


def is_platform_admin(user: User) -> bool:
    allow = {e.strip().lower() for e in get_settings().admin_emails.split(",") if e.strip()}
    return bool(user.is_admin) or user.email.lower() in allow


def require_admin(principal: Principal = Depends(current_principal)) -> Principal:
    if principal.api_key_workspace or not is_platform_admin(principal.user):
        raise HTTPException(403, "platform admin only")
    return principal


def workspace_role(db: Session, principal: Principal, workspace_id: str) -> tuple[Workspace, str]:
    ws = db.get(Workspace, workspace_id)
    if ws is None:
        raise HTTPException(404, "workspace not found")
    if principal.api_key_workspace and principal.api_key_workspace != workspace_id:
        raise HTTPException(403, "API key is not valid for this workspace")
    m = db.scalar(select(Membership).where(Membership.user_id == principal.user.id, Membership.org_id == ws.org_id))
    if not m and not principal.api_key_workspace and is_platform_admin(principal.user):
        return ws, "admin"  # platform admins can inspect and operate every tenant (all actions are audited)
    if not m:
        raise HTTPException(404, "workspace not found")  # do not leak existence across tenants
    return ws, m.role


def require(min_role: str):
    def dep(workspace_id: str, principal: Principal = Depends(current_principal), db: Session = Depends(get_db)):
        ws, role = workspace_role(db, principal, workspace_id)
        if ROLE_RANK[role] < ROLE_RANK[min_role]:
            raise HTTPException(403, f"requires {min_role} role")
        return ws, principal
    return dep
