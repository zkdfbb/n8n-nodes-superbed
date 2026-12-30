# Superbed for n8n

Upload image files from a workflow to [Superbed](https://www.superbed.cc/) and receive public HTTPS image URLs for product catalogs, CSV exports and publishing. The node is free and MIT-licensed; Superbed API access requires an eligible service plan.

## Credentials

Create an API key in your Superbed account, then select the Superbed API credential in n8n. The node uses the international API at `https://api.superbed.cc`. It never sends your key to a user-configurable URL.

## Usage

Connect a node with binary image output, such as Google Drive Download, to Superbed. Choose Image → Upload and set Input Binary Field to the name of that output (default `data`). Each input item returns `id` and `url`. Map the URL to your product image column in Google Sheets or a catalog import.

Only JPEG, PNG, GIF, WebP and AVIF images up to 20 MiB are supported. The node checks file signatures and rejects a mismatched media type. Images are public; do not upload sensitive files. The service may impose additional format, size and quota limits. A failed upload is reported for its input item; automatic retries may upload duplicates. No delete or remote URL-fetch operation is included.

Programmatic implementation is necessary to read workflow binary data, construct the multipart API request, enforce size and MIME checks, validate the upload response and link each result to its source item.

## Development

Use Node 26.13.1. Run `npm ci --ignore-scripts --legacy-peer-deps`, `npm run lint`, `npm run build` and `npm test`. Use `npm run dev` for local n8n integration tests. A public release and n8n verification require separate publishing and review.

The CI workflow checks the stable n8n 2.50.21 workflow API. The release workflow publishes a provenance-attested npm release using trusted publishing. It runs only when manually started on main and does not use a permanent npm token.
