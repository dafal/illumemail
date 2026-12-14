# **Illumemail**

Illumemail is a lightweight Node.js-based service that converts `.eml` email files into JPEG images. This project leverages Large Language Models  to expedite the development process. The generated code is optimized for deployment in Docker and offers a seamless approach to rendering email content for visualisation or archival purposes.

---

## **Features**

- Parse and render `.eml` files into visually accurate JPEG images.
- Includes essential email metadata such as `Message-ID`, `From`, `To`, and `Subject` in the rendered image.
- Optionally renders an Outlook-style attachment strip above the message body, showing each attachment's file-type icon, name, size, and declared MIME type (no file contents are previewed). Images embedded in the message body are excluded by default, so only genuine attachments are listed. Off by default; enable with `ATTACHMENT_BANNER=1` or per request with `?attachment_banner=1`.
- Optionally renders a dark-mode version of the email, with text, backgrounds and borders flipped to dark and images left exactly as they are. Ask for `?theme=dark`, or `?theme=both` to get the light and dark renders from a single page load (images are fetched once).
- Fully Dockerized for easy deployment.
- Security-focused, running as a non-root user inside the container.

---

## **Getting Started**

### **Prerequisites**
- **Docker**: Ensure Docker is installed on your system. [Install Docker](https://docs.docker.com/get-docker/)

---

### **Installation**

1. Clone the repository:
```bash
   git clone https://github.com/your-repo/illumemail.git
   cd illumemail
```

2. Build the Docker image:
```bash
docker build -t illumemail .
```
3. Run the Docker container:
```bash
docker run -p 5000:5000 --shm-size=1g illumemail
```
> **Note:** `--shm-size=1g` is important. Chrome stores shared memory in
> `/dev/shm`, which Docker defaults to 64MB — too small for rendering and a
> common cause of `Protocol error: Connection closed` crashes. The bundled
> `docker-compose.yml` sets this for you via `shm_size`.

### Usage
**Upload an .eml File**
To convert an .eml file to a JPEG, send a POST request to the /convert endpoint with the .eml file as a multipart upload.
**Example with curl:**
Using multipart-form:
```bash
curl -X POST -F "eml_file=@sample.eml" http://localhost:5000/convert --output output.jpeg
```

Using api endpoint:
```bash
base64 sample.eml > encoded_file.txt
curl -X POST http://localhost:5000/convert-api \
-H "Content-Type: application/json" \
-d @- <<EOF > output.jpeg
{
  "eml_content": "$(cat encoded_file.txt)"
}
EOF
```
**Response**
- On success, the service returns the rendered JPEG image as the response.
- Metadata such as Message-ID, Subject, and From are included as HTTP response headers. `X-Email-Theme` names the theme that was rendered.
- With `theme=both` the response is JSON instead, holding both renders as base64-encoded JPEGs: `{"light": "...", "dark": "..."}`.

**Dark mode**

```bash
# Dark-mode render only
curl -X POST -F "eml_file=@sample.eml" "http://localhost:5000/convert?theme=dark" --output dark.jpeg

# Light and dark from one render; images are loaded once
curl -X POST -F "eml_file=@sample.eml" "http://localhost:5000/convert?theme=both" \
  | jq -r '.dark' | base64 -d > dark.jpeg
```

The dark render is produced from the same loaded page as the light one: after the light screenshot the service recolours the rendered DOM in place (flipping the lightness of text, background and border colours while keeping their hue) and takes a second screenshot. Nothing is reloaded, so remote images, fonts and tracking pixels are requested exactly once per conversion. Images themselves are never altered, so logos and screenshots keep their original colours. Text placed on a background image keeps its original colour too, since the image it has to stay readable against does not change.
**Environment Variables**

| Variable | Default | Description |
| -------- | ------- | ----------- |
| PORT | 5000 | Port on which the application runs. |
| MAX_FILE_SIZE_MB | 20 | Maximum file size (in MB) for uploaded .eml files. |
| MAX_SCREENSHOT_HEIGHT | 15000 | Maximum height (in pixels) for generated screenshots. Prevents memory issues with very long emails. |
| LOG_LEVEL | info | Logging verbosity level: `error`, `warn`, `info`, `debug`. |
| LOG_FORMAT | json | Log output format: `json` (structured), `pretty` (colorized with metadata), `simple` (minimal). |
| OFFLINE_MODE | 0 | When set to `1`, blocks all outgoing network requests during rendering (remote images, fonts, tracking pixels, etc. will not be loaded). |
| RENDER_NETWORK_WAIT_MS | 20000 | How long (in ms) to wait for remote resources (images, fonts, tracking pixels) to finish loading before taking the screenshot anyway. When the wait runs out the render does not fail: the outstanding loads are stopped, the screenshot shows what has loaded, and the response carries `X-Render-Network-Incomplete: true`. Must be a whole number; clamped to 1000–35000, anything else falls back to the default. |
| ATTACHMENT_BANNER | 0 | When set to `1`, renders the attachment strip above the message body. Off by default; can be overridden per request (see below). |
| ATTACHMENT_BANNER_INLINE | 0 | When set to `1`, the banner also lists parts embedded in the HTML body (`cid:` images such as logos and signature graphics), tagged `inline`. By default only genuinely attached files are listed. |
| THEME | light | Default rendering theme: `light`, `dark`, or `both` (JSON response with both renders). Can be overridden per request (see below). |

**Per-request overrides**

The attachment settings and the theme can be changed for a single request with a query parameter, which takes precedence over the environment variable. Accepted values for the boolean flags are `1`/`true`/`yes`/`on` and `0`/`false`/`no`/`off`.

| Parameter | Effect |
| --------- | ------ |
| `attachment_banner` | `1` renders the banner, `0` suppresses it. |
| `attachment_banner_inline` | `1` also lists inline `cid:` parts (tagged `inline`), `0` lists only real attachments. |
| `theme` | `light`, `dark`, or `both`. Any other value is rejected with HTTP 400. |

```bash
# Enable the banner on an instance that has it off
curl -X POST -F "eml_file=@sample.eml" "http://localhost:5000/convert?attachment_banner=1" --output output.jpeg

# Also list the images embedded in the message body
curl -X POST -F "eml_file=@sample.eml" "http://localhost:5000/convert?attachment_banner=1&attachment_banner_inline=1" --output output.jpeg
```

If a message carries only inline parts, no banner is rendered unless `attachment_banner_inline=1`.

`/convert-api` accepts the same query parameters, and also `attachment_banner`, `attachment_banner_inline` and `theme` fields in the JSON body (the query parameter wins if both are given).

## Development
To run the application locally:
1. Install dependencies:
```bash
npm install
```
2. Start the application:
```bash
node server.js
```
3. Access the service at http://localhost:5000.

### Debug and Logging
Illumemail includes comprehensive logging capabilities to help troubleshoot issues and monitor performance:

**Log Levels:**
- `error` - Only critical errors
- `warn` - Warnings and errors
- `info` - General information (default) - includes request summaries and completion status
- `debug` - Detailed debugging information including:
  - Email parsing details (metadata extraction)
  - HTML generation steps
  - Puppeteer operations (page creation, rendering, screenshots)
  - Performance timing for each stage
  - File cleanup operations

**Log Formats:**
- `json` (default) - Structured JSON format, ideal for log aggregation tools
- `pretty` - Colorized output with metadata, best for development
- `simple` - Minimal console output, easiest to read

**Usage Examples:**

Enable debug logging with pretty format during development:
```bash
LOG_LEVEL=debug LOG_FORMAT=pretty node server.js
```

Production logging with structured JSON:
```bash
LOG_LEVEL=info LOG_FORMAT=json node server.js
```

Using Docker with debug logging:
```bash
docker run -p 5000:5000 -e LOG_LEVEL=debug -e LOG_FORMAT=pretty illumemail
```

**What Gets Logged:**

At `info` level:
- Server startup configuration
- Incoming requests (file size, endpoint)
- Processing completion with timing breakdown
- Error messages

At `warn` level (warnings):
- Screenshot height truncation (when emails exceed MAX_SCREENSHOT_HEIGHT)

At `debug` level (everything above plus):
- Email parsing progress and extracted metadata
- HTML generation details (content type, lengths)
- Page dimensions (width/height)
- Puppeteer step-by-step operations
- Screenshot capture details
- File cleanup operations
- Performance timing for each pipeline stage

**Response Headers:**
When a screenshot is truncated due to height limit, the following headers are included:
- `X-Screenshot-Height-Truncated: true`
- `X-Actual-Page-Height: [pixels]` - The actual email height
- `X-Captured-Height: [pixels]` - The maximum captured height

Every successful response also carries:
- `X-Render-Network-Incomplete: true|false` - `true` when some remote resources (for example a tracking pixel on a host that never answers) were still loading after `RENDER_NETWORK_WAIT_MS`; the screenshot then shows the email without them. The success log line records the same flag as `networkIncomplete`, with `pendingRequestCount` (the URLs are logged at `debug` level only).

**Render time limit:**
A whole render (page load, network wait and screenshots) is limited to 50 seconds, so a caller with a 60-second timeout always gets an answer. If that limit is reached the request fails with HTTP 504. The browser tab used for a render is always closed afterwards, on success and on failure alike.

To check the network-wait cap locally, run `node scripts/verify-render-wait-cap.js`: it serves an email whose image points at a server that never answers and checks that a screenshot still comes back within the cap.

## Docker Compose
A `docker-compose.yml` is included. Start the application with:
```bash
docker compose up --build
```
The compose file sets a few things that matter for stability:

- **`shm_size: "1gb"`** — gives Chrome a large RAM-backed `/dev/shm` so
  rendering stays fast and avoids the 64MB-default `Connection closed` crash.
- **`healthcheck`** — runs `healthcheck.js`, which probes `/health` and reports
  the container unhealthy when Puppeteer is down.
- **`autoheal` sidecar** — restarts the container when it goes unhealthy. A bare
  healthcheck only *marks* a container unhealthy; on standalone Docker/Compose
  something has to act on it. Remove the sidecar under Swarm/Kubernetes, which
  restart on failing health/liveness checks natively.


## Known Limitations
- Supports only .eml files for input (no msg).
- Rendering relies on Puppeteer, so ensure the necessary dependencies are available.

## Contributing
Contributions are welcome! To contribute:
1. Fork the repository.
2. Create a feature branch.
3. Submit a pull request.

## License
Illumemail is released under the MIT License.

## Contact
For support or inquiries, contact:
Eric Daras
eric@daras.family
