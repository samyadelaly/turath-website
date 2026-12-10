# TURATH Image Control Center

Private image-review workspace for TURATH. The website product catalog and the nine registered TURATH_Image_Exchange manifests are read-only. Product image previews are streamed from Google Drive using the dedicated read-only Service Account.

## Preview environment variables

Configure these for the `image-control-center-preview` branch only:

- `TURATH_GOOGLE_SERVICE_ACCOUNT_JSON`: complete JSON key for `turath-image-control-center-re@turath-admin-sync.iam.gserviceaccount.com`.
- `TURATH_CONTROL_CENTER_USER` and `TURATH_CONTROL_CENTER_PASSWORD`: private workspace login.
- `BLOB_READ_WRITE_TOKEN`: created automatically by the connected private Vercel Blob store. It must remain scoped to Preview / `image-control-center-preview`.

Never commit credentials or paste them into browser code, source files, logs, or chat.

## Image review workflow

- Select a catalog product; the Exchange candidates appear in the review gallery.
- Duplicate groups are derived from the exact-duplicate and similar-angle manifests, SHA-256 values, and perceptual hashes when those values are present.
- Select one or more images and assign the main image or thumbnails separately for Desktop, Tablet, and Mobile.
- Approve for this product, exclude from this product, or defer for later review.
- Drafts are saved to private Vercel Blob storage per product and can be loaded on another device using the same workspace login.
- The diagnostics endpoint performs a temporary private-storage write/read/delete check before the workspace reports the storage connection as healthy.

## Safety boundaries

- Google Drive access remains `drive.readonly`.
- Original product images, Exchange manifests, and their folder structure are never modified, moved, renamed, or deleted.
- Review drafts are stored separately in the private Vercel Blob store; they do not alter AI matching files or the Human Review source.
- Saving a draft is not final human approval and does not publish or update the TURATH website.
- The private Blob token is configured for the Preview branch only. Do not add it to Production.
