# The Bulgarian Brief

A Bulgarian news aggregator with RSS headlines, topic filters, search, and links to the original articles.

## Quick start

Requires npm, Docker with Compose, and **Node.js 22.22.2+, on the supported release lines. Start Docker, then run these commands from the project folder.

```sh
npm ci
npm run dev:local
```

Open [localhost:5173](http://localhost:5173). The command starts MongoDB, the API, the frontend, and the RSS collector. After the first collection, click **Refresh news** if the feed is empty.

Press **Ctrl+C** to stop the app. Run `npm run db:down` to stop MongoDB and keep its data.

