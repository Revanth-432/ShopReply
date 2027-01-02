# ShopReply owner authentication

## Local setup

Verified owners sign in with their password. Unverified owners need mailbox access on their next password sign-in. Before creating new password accounts, configure owner mail and a separate OTP secret. Google sign-in is optional and disabled by default.

Use the existing `backend/.env`. For a fresh checkout only, copy `backend/.env.example` if the file is absent. Keep existing MongoDB, session, provider and email settings. Never commit real values. No frontend secret or Google client secret is needed.

```dotenv
MONGODB_URI=<your MongoDB connection URI>
SESSION_SECRET=<independent persistent random secret>
SHOPREPLY_PUBLIC_URL=http://127.0.0.1:5173
SHOPREPLY_EMAIL_FROM=ShopReply <no-reply@your-verified-domain.example>
SHOPREPLY_EMAIL_SECRET=<existing private mail secret>
RESEND_API_KEY=<Resend sending key>
AUTH_OTP_SECRET=<new independent random secret>
GOOGLE_AUTH_ENABLED=false
GOOGLE_CLIENT_ID=
```

Use independently generated secrets with at least 32 random bytes each. Use a password manager or your secret manager to generate and store them. Keep the existing session and email secrets stable. Rotating them can end sessions or invalidate private links. Restart the backend after changing configuration. Only the public Google client ID is returned to the browser through `GET /api/auth/options`.

For a checkout with existing dependencies, install the new backend dependency from the lockfile first. Use separate PowerShell terminals.

```powershell
Set-Location D:\Projects\ShopReply\backend
npm ci
npm run dev
```

```powershell
Set-Location D:\Projects\ShopReply\frontend
npm ci
npm run dev
```

The API listens on [127.0.0.1:3001](http://127.0.0.1:3001/api/health). Open [Sign in](http://127.0.0.1:5173/#login) or [Create an account](http://127.0.0.1:5173/#register). Keep the same hostname throughout sign-in. The Vite proxy already handles the API. For later starts, run just `npm run dev` in each folder.

## Resend

1. Under **Domains** in Resend, add a sending domain you control. Publish the exact DNS records shown by Resend and wait for verification. See [Resend domain setup](https://resend.com/docs/dashboard/domains/introduction).
2. Use a sending key scoped to that domain where possible. Set `SHOPREPLY_EMAIL_FROM` to a valid sender on it. Reuse the existing sender, mail secret and key if already configured. A restricted test sender can only reach provider-approved test recipients.
3. Set `SHOPREPLY_PUBLIC_URL` to the exact browser origin, without a path, user info, query or fragment. Use HTTPS outside local testing. Set `AUTH_OTP_SECRET` independently. No additional provider is used.
4. Disable click tracking and link rewriting for authentication messages. Serve `/reset-password` through the frontend SPA fallback. Keep analytics, request-body logging, error recordings and third-party scripts away from sensitive pages and API bodies. The reset credential starts in the URL fragment, is immediately removed from browser history and is submitted only in POST bodies.
5. Test only with an authorized mailbox. Review the HTML and plain-text parts of each template. Check expiry, reset navigation, sign-in and account-change notices. Existing visitor verification, conversation replies, appointment notices and owner alerts use separate flows.

Missing configuration returns an unavailable response. Code and recovery requests use conditional acknowledgements to protect account privacy. Acknowledgement does not establish delivery. Delivery runs asynchronously. Provider errors emit only a generic warning or safe status. Security changes stay saved even if notification fails. There is no durable mail retry queue.

## Google Identity Services

1. In [Google Cloud Console](https://console.cloud.google.com/), select the intended project. Open **Google Auth Platform**. Complete **Branding** and **Audience**, including the support address, app name, approved domains and any required policy URLs. Keep a testing audience and add only permitted test accounts during evaluation.
2. Under **Clients**, choose **Create client** and **Web application**. Add `http://127.0.0.1:5173` under **Authorized JavaScript origins** for this project. If using localhost, also add `http://localhost` and `http://localhost:5173` and open the matching origin. Use a separate client with the exact HTTPS site origin for production. Do not add paths, API URLs or wildcard origins.
3. Copy the web client ID ending in `.apps.googleusercontent.com` to `GOOGLE_CLIENT_ID`. Set `GOOGLE_AUTH_ENABLED=true` and restart the API. Use the GIS popup and JavaScript callback. There is no authorization-code exchange, OAuth redirect endpoint or secret to put in Vite.
4. The same-origin `/google-signin.html` hosts the official GIS button and initializes once per challenge. Keep it restricted to same-origin framing. Permit Google's GIS resources on that page as described in [Google's setup guidance](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Test popup and FedCM behavior with the actual site policies and browser settings. Keep dashboard and public widget framing rules unchanged.
5. Test a cancelled popup, a new signup with permission to manage the business, returning sign-in, a same-email collision and linking from Account & Security. Review your actual legal terms and consent copy before release. The local checkbox confirms account creation and business authorization. No legal policy has been invented or published.

The browser relays the credential through an origin- and window-checked message and a CSRF-protected POST. The official `google-auth-library` checks the signed ID token. The server checks audience, issuer, expiry, verified email and an expiring one-use nonce tied to the browser's signed CSRF token and owner context. The unique subject identifies returning users. Email alone never links an account. Non-Gmail addresses without a Google-hosted domain need separate signup mailbox proof. See [ID token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) and the [GIS JavaScript reference](https://developers.google.com/identity/gsi/web/reference/js-reference).

## Account behavior

- **Password signup** starts a five-minute challenge with a pending password hash. Only successful verification creates a User. The existing owner shop creation and onboarding flow then runs. An abandoned challenge cannot create a shop. Resending replaces the old generation. Use **Change email** to correct the address.
- **Existing owners** keep their current hashes and shop ownership. After a correct password, an unverified owner must enter a one-time email verification code before receiving a new session. Existing sessions can also verify under **Profile → Account & Security**. Only verified password accounts can reset passwords. If an unverified owner has forgotten their password, this version provides no identity-proofing or manual recovery service. Existing visitor or notification verification does not count as owner verification.
- **Mailbox verification** requires a registration or correct password. Passwordless login is disabled. Six digits, five minutes, a 60-second resend cooldown and five failed guesses per challenge are fixed server policies. Server-side HMAC binds codes to purpose and generation. Atomic database consumption prevents replay. Requests are throttled by IP, address and challenge. Signed-in sensitive requests are also throttled by owner.
- **Recovery** is limited to verified password accounts. A random 32-byte credential is stored as a digest with a 15-minute deadline. A new request replaces the old digest. Previewing the page never changes a password. The final POST checks confirmation, atomically updates the password, removes the digest and increments the session version. The user signs in again. See the [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).
- **Account & Security** shows the existing shop name as the account label, the registered email, its verification state and connection state. The existing owner model has no separate personal name. Password owners submit their current password for changes, Google linking, unlinking or sign-out everywhere. A matching, independently verified local email is required to link. Google-only users must have recently authenticated with their connected Google account to set a password or revoke sessions. The window is five minutes.  Unlinking requires a verified email and usable password.
- **Sessions** are regenerated on authentication and stored through Express and MongoDB. The default browser session has a 12-hour server deadline. Remember me sets a 30-day cookie and deadline. Cookies are HttpOnly, SameSite=Lax and Secure under `NODE_ENV=production`. Existing signed CSRF cookies and headers remain required on writes. Session version checks invalidate other devices on password and connection changes. Sign out everywhere invalidates the current session too. Previous sessions without a version use version zero until revoked or expired.
- **Storage** adds optional User fields for Google subject, email proof, signup consent, password format, password change time, session version and reset digest/deadline. Unique partial indexes cover optional Google subjects and reset digests. A separate AuthChallenge collection has a TTL index and unique challenge identifiers. Every use checks expiry in the query. The user collection has no TTL deletion. No migration edits existing passwords or owners. New passwords retain the 8–128 character rule and use a domain-separated SHA-256 prehash followed by bcrypt cost 12 to avoid bcrypt truncating long input. Legacy bcrypt comparisons remain unchanged.

## Verification and release boundary

Use a disposable MongoDB server distinct from the application server. The test guard accepts a dedicated test URL and rejects sharing the configured application host and port. Start an isolated local instance in a new PowerShell terminal if needed.

```powershell
$dir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
& 'C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe' --dbpath $dir.FullName --port 37461 --bind_ip 127.0.0.1
```

```powershell
Set-Location D:\Projects\ShopReply\backend
$env:SHOPREPLY_TEST_MONGODB_URI='mongodb://127.0.0.1:37461/shopreply_test'
node --test test/owner-auth.test.js
npm test
Set-Location ..\frontend
npm test
npm run lint
npm run build
```

The authentication tests use a fake inbox and mock the Google ticket verifier. Other business suites seed isolated legacy accounts and exercise the real password login. Never substitute a customer database.

Browser checklist

1. Register a fictional account. Confirm onboarding is unavailable before verification, then paste a code and finish or skip setup. Check the dashboard and account drawer.
2. Change the password, sign out, sign in with the updated password, and test Remember me in a separate browser profile. Verify an open second session loses access after sign-out everywhere.
3. Request a reset, open the link, confirm the fragment disappears, change the password and try reusing the link. Confirm the new password works and the old one fails.
4. With Google configured, check the consent step, new-owner onboarding, returning sign-in, same-email conflict, linking and safe unlinking. Verify separate shops retain their own data.
5. Test keyboard focus, numeric input, narrow devices, reduced motion and real email clients.

Local integration is implemented. Live Google keys, popup behavior, real Resend delivery, HTTPS cookie behavior, external DNS, account recovery policy and production deployment have not been verified. No production-readiness sign-off is implied. Before multiple replicas, replace process-local rate limit counters with shared storage. Verify the trusted proxy count, session secrets, log redaction, provider outage handling, secure cookies, unique indexes and abuse monitoring in private staging.

