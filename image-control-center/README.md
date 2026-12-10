# TURATH Image Control Center

Hosted, read-only image workspace. The website product catalog is read from the public TURATH website repository; the nine registered TURATH_Image_Exchange manifests and previews are read from Google Drive using a Google Service Account.

## Vercel Preview environment variables

Set all values for Preview only (not Production):

- TURATH_GOOGLE_SERVICE_ACCOUNT_JSON: the complete JSON key file downloaded for turath-image-control-center-re@turath-admin-sync.iam.gserviceaccount.com.
- TURATH_CONTROL_CENTER_USER: a unique login name for this private workspace.
- TURATH_CONTROL_CENTER_PASSWORD: a long, unique password.

Do not paste the JSON key into GitHub, the browser, source files, chat messages, or logs. Do not upload it to the website repository.

The service account must have Viewer access to only these two Drive folders:
- Turath products  (the trailing space in the actual folder name is intentional).
- TURATH_Image_Exchange.

The backend requests only the drive.readonly scope. It validates all nine Exchange files against the registered names, parent folder, exact byte sizes, and SHA-256 digests before enabling previews.

## Safety

This release is strictly read-only. It does not save selections, approve/reject images, write to Drive, import files, modify originals, update the website, publish, or change Gallery V3 or n8n. The Human Review snapshot is not placed in the public repository; its status is shown as separate/not loaded.

Vercel's Node.js server entrypoint is server.ts. The application uses only Node built-in modules and fetch; no persistent local filesystem is used.
