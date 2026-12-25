<p align="center">
  <img src="public/favicon.svg" alt="VPS Catch" width="84" height="84">
</p>

<h1 align="center">VPS Catch</h1>

<p align="center">
  A self-hosted VPS price and stock tracker built with Cloudflare Workers and D1.<br>
  <a href="README.md">简体中文</a> · <a href="https://vps-catch-demo.pet-img-lab.workers.dev/">Live demo</a> · <a href="https://github.com/dingxiaopi/vps-catch/releases">Releases</a> · <a href="LICENSE">MIT</a>
</p>

![VPS Catch card view with fictional providers and prices](docs/preview.png)

The interface is in Simplified Chinese. The demo uses fictional providers and prices.

## What it does

- **See what you get.** Every plan is drawn as a small machine from its real specs: body layers show memory, drive bays show disk, the chip shows cores and the colour shows the region. Plans out of stock are only an outline.
- **Learn the terms.** `/learn` explains each spec, what each size is good for and what common jobs need, with live lowest prices. `/sources` lists every provider, its plan count and when it was last checked.
- **Build one.** `/build` has sliders for memory, cores, disk and traffic. It shows the lowest listed price for that spec, and what one step more or less would cost.
- **Compare plans.** Filter by region, route, specs, bandwidth and budget, or type a request such as `日本 2G $20/年`. Prices in different currencies and billing cycles are converted to one yearly or monthly figure, and the amount you actually pay is always shown.
- **See the market.** `/map` plots every offer in stock by memory and yearly cost, with a line marking the lowest price at each memory size. `/catch` suggests up to three servers for a use case and budget, and has a playable claw machine. `/flock` finds the cheapest set of servers across several regions, each from a different provider.
- **Ask an AI assistant.** Point any MCP client at `/mcp` to search offers and check prices. It is read-only and needs no login.
- **Track prices.** Each plan keeps its own price history. Follow a plan or a saved filter and the header tells you on your next visit when it is back in stock or cheaper. RSS works too, including the whole site at `/changes.rss`.
- **Check an offer.** Paste a whole promotion on `/tools`, or straight into the home search box, and every plan in it is read in your browser and rated against similar plans in stock. You can also enter a single quote by hand. For a second-hand server, `/remaining` works out what the unused days are still worth and compares that with the asking price.
- **Plan renewals.** Record the servers you own (one click from a plan page), get a reminder in the site header when one is due within a week, and compare renewing with switching. These records stay in your browser.
- **Run your own site.** Manage plans in the admin area, import provider catalogues, and see failing sources on the admin home page.

## Try it locally

Requires Git, Node.js 24 or later, and npm. No keys are needed.

```sh
git clone https://github.com/dingxiaopi/vps-catch.git
cd vps-catch
npm ci
npm run demo
```

Open <http://localhost:8788>.

## Deploy

You need a Cloudflare account.

```sh
npx wrangler login
npx wrangler d1 create vps-deals        # add the database_id to d1_databases in wrangler.jsonc
npm run db:remote                       # create the tables
npm run deploy
npx wrangler secret put ADMIN_PASSWORD  # the admin area stays closed until this is set
npx wrangler secret put IMPORT_TOKEN    # used by the importer; choose a different value
```

A new site starts empty. Add plans at `/admin`, or import provider catalogues with `npm run crawl`. The default configuration targets the Workers Paid plan. On the free plan, remove the `limits` block from `wrangler.jsonc`.

The [Chinese README](README.md) covers imports, scheduled jobs, usage limits and customization in detail.

## Data rules

- Details a provider does not publish are shown as unknown, never guessed.
- Implausible price jumps are held until a second reading confirms them.
- Exchange-rate movements are not reported as price drops.
- Affiliate commission does not affect ranking.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Catalogue collection uses [resnode-radar](https://github.com/Mr-HRJ/resnode-radar), a separate MIT-licensed project.
