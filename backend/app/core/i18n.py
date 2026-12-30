"""Bilingual English (en) & Khmer (km) backend error localization (FR-I18N-003)."""
from fastapi import HTTPException, Request

MESSAGES: dict[str, dict[str, str]] = {
    "ERR_INVALID_CREDENTIALS": {
        "en": "Invalid email or password.",
        "km": "អ៊ីមែល ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ។",
    },
    "ERR_ACCOUNT_SUSPENDED": {
        "en": "This account has been suspended by an administrator.",
        "km": "គណនីនេះត្រូវបានផ្អាកដោយអ្នកគ្រប់គ្រងប្រព័ន្ធ។",
    },
    "ERR_RATE_LIMITED": {
        "en": "Too many attempts. Please try again later.",
        "km": "ការព្យាយាមច្រើនដងពេក។ សូមព្យាយាមម្តងទៀតនៅពេលក្រោយ។",
    },
    "ERR_UNAUTHORIZED": {
        "en": "Authentication required or session expired.",
        "km": "តម្រូវឱ្យចូលប្រព័ន្ធ ឬសម័យប្រើប្រាស់បានផុតកំណត់។",
    },
    "ERR_FORBIDDEN": {
        "en": "You do not have permission to perform this action.",
        "km": "អ្នកមិនមានសិទ្ធិអនុវត្តសកម្មភាពនេះទេ។",
    },
    "ERR_NOT_FOUND": {
        "en": "Requested resource was not found.",
        "km": "រកមិនឃើញធនធានដែលបានស្នើសុំទេ។",
    },
    "ERR_DUPLICATE_NAME": {
        "en": "An item with the same name already exists in this folder.",
        "km": "មានឯកសារ ឬថតឯកសារដែលមានឈ្មោះដូចគ្នារួចហើយនៅក្នុងថតនេះ។",
    },
    "ERR_CYCLE_DETECTED": {
        "en": "Cannot move a folder into itself or one of its subfolders.",
        "km": "មិនអាចផ្លាស់ទីថតឯកសារចូលទៅក្នុងខ្លួនវា ឬថតរងរបស់វាបានទេ។",
    },
    "ERR_QUOTA_EXCEEDED": {
        "en": "Storage quota exceeded. Free up space or contact your administrator.",
        "km": "ទំហំផ្ទុករបស់អ្នកពេញហើយ។ សូមលុបឯកសារខ្លះ ឬទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ។",
    },
    "ERR_INVALID_FILE_SIGNATURE": {
        "en": "File content does not match its declared file extension.",
        "km": "មាតិកាឯកសារមិនត្រូវគ្នានឹងប្រភេទឯកសារដែលបានប្រកាសទេ។",
    },
    "ERR_BLOCKED_EXTENSION": {
        "en": "This file type is blocked by system security policy.",
        "km": "ប្រភេទឯកសារនេះត្រូវបានហាមឃាត់ដោយគោលការណ៍សុវត្ថិភាព។",
    },
    "ERR_SSRF_BLOCKED": {
        "en": "Callback download URL is not permitted.",
        "km": "តំណភ្ជាប់ទាញយក Callback មិនត្រូវបានអនុញ្ញាតទេ។",
    },
    "ERR_LINK_EXPIRED": {
        "en": "This share link has expired or been revoked.",
        "km": "តំណភ្ជាប់ចែករំលែកនេះបានផុតកំណត់ ឬត្រូវបានដកហូត។",
    },
    "ERR_LINK_PASSWORD_REQUIRED": {
        "en": "Password required to access this shared link.",
        "km": "តម្រូវឱ្យបញ្ចូលពាក្យសម្ងាត់ដើម្បីចូលមើលតំណភ្ជាប់នេះ។",
    },
    "ERR_WEAK_PASSWORD": {
        "en": "Password must be at least 12 characters with mixed character classes.",
        "km": "ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ១២ តួអក្សរ និងមានអក្សរធំ អក្សរតូច និងលេខ។",
    },
    "ERR_TOKEN_REUSE": {
        "en": "Refresh token reuse detected. All sessions have been revoked.",
        "km": "រកឃើញការប្រើប្រាស់ Token ឡើងវិញ។ សម័យទាំងអស់ត្រូវបានដកហូត។",
    },
    "ERR_MALWARE_DETECTED": {
        "en": "Upload rejected: malware or virus signature detected.",
        "km": "ការផ្ទុកឡើងត្រូវបានបដិសេធ៖ រកឃើញមេរោគ ឬហត្ថលេខាមេរោគក្នុងឯកសារ។",
    },
    "ERR_SSO_DISABLED": {
        "en": "External LDAP/OIDC authentication is not enabled.",
        "km": "ការចូលប្រព័ន្ធតាម LDAP/OIDC មិនត្រូវបានបើកដំណើរការទេ។",
    },
    "ERR_TOTP_REQUIRED": {
        "en": "Two-factor authentication code is required.",
        "km": "តម្រូវឱ្យបញ្ចូលលេខកូដផ្ទៀងផ្ទាត់ ២ ជំហាន (2FA)។",
    },
    "ERR_INVALID_TOTP": {
        "en": "Invalid two-factor authentication code.",
        "km": "លេខកូដផ្ទៀងផ្ទាត់ ២ ជំហានមិនត្រឹមត្រូវទេ។",
    },
}


def resolve_locale(request: Request | None) -> str:
    if not request:
        return "en"
    lang = (request.headers.get("accept-language") or "en").lower()
    if lang.startswith("km"):
        return "km"
    return "en"


def localized_error(code: str, status_code: int, request: Request | None = None, detail: str | None = None, headers: dict | None = None) -> HTTPException:
    loc = resolve_locale(request)
    msg = detail or MESSAGES.get(code, {}).get(loc) or MESSAGES.get(code, {}).get("en") or code
    return HTTPException(
        status_code=status_code,
        detail={"error_code": code, "message": msg, "locale": loc},
        headers=headers,
    )
