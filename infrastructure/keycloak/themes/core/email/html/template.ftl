<#import "brand-copy.ftl" as brand>
<#macro emailLayout>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    a { color: #18181b; }
    p { line-height: 1.6; }
  </style>
</head>
<body style="margin:0;padding:24px;background:#f4f4f5;color:#18181b;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;border:1px solid #e4e4e7;background:#ffffff;border-collapse:separate;">
          <tr>
            <td style="padding:24px 28px;border-bottom:1px solid #e4e4e7;">
              <table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
                <tr>
                  <td style="vertical-align:middle;">
                    <img src="${url.resourcesPath}/core-wordmark-black.png" alt="${brand.name}" width="144" height="48" style="display:block;width:144px;height:48px;">
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;color:#27272a;">
              <#nested>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;border-top:1px solid #e4e4e7;color:#71717a;font-size:12px;">
              ${brand.name} - ${brand.descriptor}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
</#macro>
