# Supabase email templates

Paste these in **Supabase → Authentication → Emails → Templates**. The app logs people in
with a 6-digit code, so the templates show `{{ .Token }}` instead of a link.

Use the same subject and body for **Confirm signup** (first login with a new email) and
**Magic Link** (later logins).

**Subject**

```
O teu código Bilheteira: {{ .Token }}
```

**Body**

```html
<div style="font-family: system-ui, sans-serif; max-width: 420px; margin: auto; padding: 24px">
  <h2 style="margin: 0 0 16px">🎟️ Bilheteira</h2>
  <p>O teu código para entrar:</p>
  <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; margin: 16px 0">{{ .Token }}</p>
  <p style="color: #555">Expira em 10 minutos. Se não foste tu, ignora este email.</p>
  <hr style="border: none; border-top: 1px solid #ddd; margin: 24px 0" />
  <p style="color: #888; font-size: 13px">
    Your Bilheteira login code is <b>{{ .Token }}</b>. It expires in 10 minutes.
    If you didn't ask for it, ignore this email.
  </p>
</div>
```

The same code email is used when someone adds a new email to their profile (to prove it is
theirs).
