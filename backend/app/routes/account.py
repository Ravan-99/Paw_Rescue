"""Authenticated account lifecycle endpoints."""

from flask import Blueprint, Response, g, jsonify

from app.auth import require_auth
from app.services.supabase_client import get_supabase_client

account_bp = Blueprint("account", __name__, url_prefix="/api/account")


@account_bp.delete("")
@require_auth
def delete_my_account() -> tuple[Response, int]:
    """Permanently delete the authenticated user's account."""
    get_supabase_client().delete_user_account(g.current_user.id)
    return jsonify({"deleted": True}), 200
