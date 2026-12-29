# 爆了么 · Baoleme

[简体中文](./README.md) · **English** · [日本語](./README.ja.md) · [한국어](./README.ko.md)

**Find breakout posts from small creators and study their openings.** Compare views with audience size, see how each post holds attention, and save ideas worth testing.

[Open the web app](https://tools.liyue.io/topic) · [Free Monid key](https://freeapi.so) · [Download a release](https://github.com/liyue-aigc/baoleme/releases/latest)

![Dashboard with keywords, platforms and follower filters](./docs/guide/en-list.png)

> Screenshots show the built-in offline demo. Try the filters, bookmarks and details before connecting a key. Sample posts never appear in live results.

## Open the app

**Online** — Visit [tools.liyue.io/topic](https://tools.liyue.io/topic). No app account is required. The default language is Simplified Chinese. Choose **English** from the globe menu at the bottom left. On a phone, open the top-left menu first.

**On your computer** — Install [Node.js](https://nodejs.org/) 22 or later. Run these commands in a terminal. The GitHub release includes the interface and a local server.

```sh
npm install -g https://github.com/liyue-aigc/baoleme/releases/latest/download/baoleme.tgz
baoleme
```

Open [http://127.0.0.1:3210/topic](http://127.0.0.1:3210/topic). Keep the terminal open while using the app. Next time, run `baoleme`. Press `Ctrl+C` to stop. The server listens only on your computer.

| Task | Action |
| --- | --- |
| Change a busy port | Run `baoleme --port 3211` and open the URL it prints |
| Check version or help | `baoleme --version` or `baoleme --help` |
| Update | Stop the app and repeat the global install command |
| Uninstall | `npm uninstall -g baoleme`. Clear browser data separately if needed |

## Research one topic

### 1. Connect your own key

Get a key from [freeapi.so](https://freeapi.so) without a card or [create one in Monid](https://app.monid.ai/access/api-keys). Click **Monid Key**, paste it, click **Test connection**, then **Save & connect**. Connecting alone does not start a scan.

<img src="./docs/guide/en-key.png" width="480" alt="Empty Monid key form">

To switch keys, open the panel again and choose **Save new key**. **Disconnect & clear** removes the local connection. Revoke a key in your Monid account.

### 2. Scan a focused keyword

Suppose you're making a video about AI filmmaking. Click **+** next to **Keywords**, add `AI video`, select it, then click **Free scan**. Try a phrase your audience would actually use.

- Press `/` to search the current list by title or creator. Use a followed keyword and scan to fetch new posts.
- Free scans cover TikTok, YouTube and Reddit. Open **Reddit trends** for community posts.
- Start with **Followers ≤ 10K** and **Ratio ≥ 10×**. If nothing matches, try 3× or inspect **Missing data**. Check the post date and the creator’s recent work before drawing conclusions.

### 3. Read the opening and follow-up

The first demo video has 238,080 views and 1,860 followers. Dividing views by followers gives **128.0×**. Open the row. The hook promises a martial arts film from a single painting. Try writing your own opening as an outcome plus a constraint, followed by a visible first step.

<img src="./docs/guide/en-detail.png" width="440" alt="Opening lines, performance and analysis prompt">

On live posts, choose **Get captions** or **Get comments** when available. Reliable timestamps let you compare 0–3 seconds with 3–10 seconds. Lines crossing a boundary stay intact. Without timestamps, you see only the opening text. **Copy analysis prompt** includes the original material and any comments already fetched. Paste it into a model of your choice. The app makes no external LLM calls.

### 4. Keep useful ideas

Click the bookmark icon to add an item to **Saved**. Click the update time below the heading to revisit earlier scans. **Free usage** opens the ledger, pending runs and optional hourly refresh while the app is open. If rate limited, wait for the countdown. After a timeout, check the original run before submitting again.

## Read posts in English

On supported devices, the app uses the browser’s [Translator API](https://developer.chrome.com/docs/ai/translator-api) for live titles, openings, body text and comments. Click **Download language pack & translate** if prompted. Once ready, translation happens automatically. Choose **Show original** to compare.

Translation runs on the device with no additional translation API charge. Unsupported browsers, missing language pairs, uncertain detection or translation errors leave the original visible. Names, links, copied material and analysis use the original data. Try a supported desktop Chrome build.

## Costs and limits

| Entry | What to expect |
| --- | --- |
| Free scan | Only verified $0 endpoints for TikTok, YouTube and Reddit. Profiles, captions and comments also consume calls. [Free catalog](https://monid.ai/tools/sft) |
| X posts | Limited public index only after a $0 check. Advanced searches, individual posts, articles and extended replies require separate quotes |
| Douyin | **Douyin chart** covers the last 24 hours. Video details and transcripts require separate confirmations |
| RedNote | **Find notes** shows likes, saves and comments. Without views, ratios are unavailable. Preserve URL parameters |

Select **Review costs** to check the endpoint, price, call count and maximum cost. Only **Confirm & pay** submits a paid request. Price changes halt execution. Empty results can still cost money, so check the ledger.

## Privacy and source

Your key stays in the current tab session. Requests pass through your local service or the hosted Cloudflare Worker to Monid. The proxy code does not log the key. Never paste keys into commands, issues or screenshots. Bookmarks, history and bills stay in the browser and can differ by origin, port, device and key. Clear site data on shared computers.

[Build from source](./docs/development.md) · [Cloudflare deployment](./docs/cloudflare.md) · [MIT license](./LICENSE)
