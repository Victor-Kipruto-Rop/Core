"""The custom MFA method selector must retain native form semantics."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_authenticator_choices_use_single_native_submit_form() -> None:
    template = (
        ROOT / "infrastructure/keycloak/themes/core/login/select-authenticator.ftl"
    ).read_text()
    assert template.count('<form id="kc-select-credential-form"') == 1
    assert '<button class="core-secondary-action" type="submit"' in template
    assert (
        'name="authenticationExecution" value="${authenticationSelection.authExecId}"' in template
    )
    assert 'aria-describedby="core-auth-method-${authenticationSelection?index}"' in template
    assert 'id="core-auth-method-${authenticationSelection?index}"' in template
    assert "onclick=" not in template
