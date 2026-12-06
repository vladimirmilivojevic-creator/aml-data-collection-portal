"""FastAPI dependencies: database session, current user, role checks (RBAC) and data scoping."""

from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.models import Role, Submission, User
from app.security import decode_access_token

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

DB = Annotated[AsyncSession, Depends(get_db)]


async def get_current_user(db: DB, token: Annotated[str, Depends(oauth2_scheme)]) -> User:
    unauthorized = HTTPException(
        status.HTTP_401_UNAUTHORIZED, "Invalid or expired token", headers={"WWW-Authenticate": "Bearer"}
    )
    try:
        payload = decode_access_token(token)
    except jwt.PyJWTError:
        raise unauthorized from None
    user = await db.get(User, int(payload["sub"]))
    if user is None or not user.is_active:
        raise unauthorized
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_role(role: Role):
    """Dependency factory: allow only users with the given role."""

    async def checker(user: CurrentUser) -> User:
        if user.role != role:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Your role is not allowed to do this")
        return user

    return checker


Supervisor = Annotated[User, Depends(require_role(Role.SUPERVISOR))]
FormFiller = Annotated[User, Depends(require_role(Role.FORM_FILLER))]


async def get_visible_submission(submission_id: int, db: DB, user: CurrentUser) -> Submission:
    """A submission the user may see: supervisors see all, form fillers only their own institution's.

    Another institution's submission answers 404, not 403, so its existence is not revealed.
    """
    submission = await db.get(Submission, submission_id)
    if submission is None or (user.role == Role.FORM_FILLER and submission.institution_id != user.institution_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Submission not found")
    return submission


VisibleSubmission = Annotated[Submission, Depends(get_visible_submission)]
