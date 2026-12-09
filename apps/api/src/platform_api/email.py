import asyncio
import html
import smtplib
from email.message import EmailMessage

from platform_shared import get_settings


def send_smtp(message: EmailMessage) -> None:
    settings = get_settings()
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
        if settings.smtp_use_tls:
            smtp.starttls()
        if settings.smtp_username:
            password = settings.smtp_password.get_secret_value() if settings.smtp_password else ""
            smtp.login(settings.smtp_username, password)
        smtp.send_message(message)


def _send_smtp(message: EmailMessage) -> None:
    send_smtp(message)


async def send_workspace_invitation(
    *,
    recipient: str,
    inviter_name: str,
    workspace_name: str,
    role_name: str,
    raw_token: str,
    expires_at: str,
) -> bool:
    settings = get_settings()
    try:
        acceptance_url = (
            f"{settings.dashboard_public_url.rstrip('/')}/invitations/accept?token={raw_token}"
        )
        safe_inviter = html.escape(inviter_name)
        safe_workspace = html.escape(workspace_name)
        safe_role = html.escape(role_name)
        safe_expiry = html.escape(expires_at)
        safe_acceptance_url = html.escape(acceptance_url, quote=True)
        message = EmailMessage()
        message["Subject"] = f"Core workspace invitation: {workspace_name}"
        message["From"] = settings.smtp_from
        message["To"] = recipient
        message.set_content(
            f"{inviter_name} invited you to join {workspace_name} as {role_name}.\n\n"
            f"Accept the invitation: {acceptance_url}\n\n"
            f"This invitation expires at {expires_at}.\n"
        )
        message.add_alternative(
            f"""<div style="font-family:Inter,Arial,sans-serif;color:#18181b">
  <p>{safe_inviter} invited you to join <strong>{safe_workspace}</strong>
  as <strong>{safe_role}</strong>.</p>
  <p><a href="{safe_acceptance_url}"
  style="display:inline-block;padding:10px 14px;border-radius:7px;
  background:#18181b;color:#fff;text-decoration:none">Accept invitation</a></p>
  <p style="color:#71717a;font-size:13px">This invitation expires at
  {safe_expiry}.</p>
</div>""",
            subtype="html",
        )
        await asyncio.to_thread(send_smtp, message)
        return True
    except (OSError, smtplib.SMTPException):
        return False
