# Web Push setup

Web Push uses the browser push service with VAPID keys. There is no paid push vendor in this implementation; normal hosting and database costs still apply.

## Generate VAPID keys

Run this once in a trusted terminal after installing backend dependencies:

```bash
npx web-push generate-vapid-keys
```

Add the generated values to the backend environment (never commit the private key):

```env
VAPID_PUBLIC_KEY=<generated-public-key>
VAPID_PRIVATE_KEY=<generated-private-key>
VAPID_SUBJECT=mailto:<real-clinic-admin-email>
```

The public key is returned to authenticated dashboard clients by `GET /api/notifications/push/public-key`. The private key stays on the backend.

## Database and deployment

The branch includes a Prisma migration for `WebPushSubscription`. Apply it using the normal backend release process (`npx prisma migrate deploy`) after reviewing the migration against the target database. Do not run it against production until the branch has been reviewed and approved.

## Device setup

- Use HTTPS.
- Sign in to the staff dashboard and choose **Enable device notifications** in the notification bell menu. The user must explicitly grant browser permission.
- Android: use a current browser with Web Push support.
- iPhone/iPad: use iOS/iPadOS 16.4 or newer, add the website to the Home Screen, open it from that icon, then enable notifications from the dashboard.

Push can arrive when the website tab is closed or the staff account is logged out. The backend must remain running and the device must have internet access. A stopped backend cannot generate new notifications while it is offline.

Push text is intentionally generic and does not include patient, owner, or medical details.
