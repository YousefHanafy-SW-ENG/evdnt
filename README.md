# evdnt

A free, open-source CLI and web dashboard that turns each day's AI coding sessions and git commits into a work log.

In development. See [docs/plan.md](docs/plan.md).

```sh
pnpm install
pnpm build
pnpm evdnt --help
```

## Going online (optional)

evdnt works on your laptop without any account. If you want to open your log on your phone or on several laptops, put it online once:

```sh
evdnt online
```

It guides you one step at a time, and you can stop and go on later:

1. **Database.** Create a free database at [Turso](https://app.turso.tech). evdnt copies your log into it and checks every row.
2. **Page.** Deploy this repo to [Render](https://dashboard.render.com/blueprints) with New Blueprint Instance. It reads `render.yaml`, which describes one free service in Frankfurt. evdnt puts the three values that Render asks for on your clipboard.
3. **Address.** Paste the address of your page. evdnt tests it and opens it from then on.

Good to know:

- Render's free service sleeps after 15 minutes without visitors, and then needs about a minute to wake up.
- To update the page, push the new version to your repo.
- On a second laptop, run `evdnt online` with the same database. It joins the log that is there.
- `evdnt doctor` checks the database and the page.

### Other places for the page

The same `Dockerfile` runs anywhere. Set `DATABASE_URL`, `DATABASE_AUTH_TOKEN` and `EVDNT_PASSWORD`; [.env.example](.env.example) explains every setting. Then run `evdnt online` and answer that your page is running already.

- **Railway:** make a project from your repo, add the three variables, and generate a domain.
- **Fly.io:** run `fly launch --no-deploy`, set the internal port to 10000, add the three values with `fly secrets set`, then `fly deploy`.
- **Docker on your own server:** `cp .env.example .env`, fill it in, also `EVDNT_ADDRESS`, and run `docker compose up -d`. Put a proxy with https in front of it.

MIT license.
