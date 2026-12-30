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

### 2. Search with a follower cap and a minimum ratio

1. Select **YouTube**, press `/` and enter `AI Agent`, or choose a followed keyword.
2. Set **Followers ≤ 10K** and **Ratio ≥ 5×** above the list. Custom values such as 7,500 and 4.99× work too. Changes immediately recalculate saved results without making requests.
3. Click **Find outliers** or press Enter. Check the keyword, both thresholds, platform, actual query range and maximum cost. **Confirm & pay** starts a paid account search, then automatically reads recent posts from up to five eligible accounts per platform. Individual posts may omit the keyword.
4. To stay free, choose **Free scan** in the same dialog. Free keyword endpoints return posts first, then both filters apply. An empty search uses the selected keyword or all followed keywords. Automatic scans use free calls only.

**Which posts qualify?** At 5×, an author with 2,000 followers needs 10,000 views. A post with 9,999 views falls short. The current Monid endpoints do not accept a per-post ratio. The app divides each post’s views by actual followers. The cap and the account’s average views do not enter the calculation. Missing views, unknown followers or zero followers give `N/A` and do not count as hits. Reading posts that fall short can still cost money.

Click **Show excluded · No quota used** above the list to see which posts went over the follower limit, fell below the minimum ratio, or missed both. Each post has its own explanation. If none qualify, all appear automatically. **Back to results** restores your view. This also works on saved scans without fetching again. [View the excluded posts list (offline demo)](./docs/guide/en-excluded.png)

**Looking for smaller creators?** Check the lowest known follower count and how many posts are within your cap. Choose **Show only creators within cap** to include those below the ratio threshold. Changing the ratio filters saved results at no cost. If everyone is above the cap, try a more specific keyword. When available, the X public index can search the last seven days and TikTok can search by newest. These actions use free calls and may still return large accounts.

#### Platform coverage

| Platform | Search and billing |
| --- | --- |
| TikTok, YouTube | Paid per creator returned. Caps round up to the next supported 1,000 up to 5,000, then 5,000. Recent posts use free calls first. Wait or approve a separate charge if the quota runs out |
| Douyin, RedNote | Each follower band has its own charge. A 10K cap covers two and three bands respectively. Reading posts requires another confirmation. RedNote provides no public views, so only follower limits and engagement are available |
| All platforms | Follower search covers TikTok and YouTube. Free scans also cover Reddit, with a separate community view |
| X, Reddit | Both filters apply after fetching X posts. Reddit uses community metrics |

With a cap of 7,500, YouTube queries up to 10K and skips reading accounts with over 7,500 or unknown followers. Account and post results are cached for 24 hours. Adjusting only the ratio reuses existing results.

### 3. Read the opening and follow-up

The first demo video has 238,080 views and 1,860 followers. Dividing views by followers gives **128.0×**. Open the row. The hook promises a martial arts film from a single painting. Try writing your own opening as an outcome plus a constraint, followed by a visible first step.

<img src="./docs/guide/en-detail.png" width="440" alt="Opening lines, performance and analysis prompt">

On live posts, choose **Get captions** or **Get comments** when available. Reliable timestamps let you compare 0–3 seconds with 3–10 seconds. Lines crossing a boundary stay intact. Without timestamps, you see only the opening text. **Copy analysis prompt** includes the original material and any comments already fetched. Paste it into a model of your choice. The app makes no external LLM calls.

### 4. Keep useful ideas

Bookmark posts in **Saved**. Click the update time to open older scans. Open **Free usage** to check charges or enable hourly refresh.

**Out of free calls?** Saved results and valid cache entries remain available. Choose **Wait for free quota**, or pick one unfinished action and click **Check paid price**. Review the platform, target, endpoint and maximum charge before confirming. Each approval covers one action. Profile, transcript and comment requests need separate approvals. Cancelling, checking prices and auto-refresh never trigger paid calls. After a timeout, check the original request in the ledger first.

## Read posts in English

On supported devices, the app uses the browser’s [Translator API](https://developer.chrome.com/docs/ai/translator-api) for live titles, openings, body text and comments. Click **Download language pack & translate** if prompted. Once ready, translation happens automatically. Choose **Show original** to compare.

Translation runs on the device with no additional translation API charge. Unsupported browsers, missing language pairs, uncertain detection or translation errors leave the original visible. Names, links, copied material and analysis use the original data. Try a supported desktop Chrome build.

## Costs and limits

| Entry | What to expect |
| --- | --- |
| Free scan | Only verified $0 endpoints for TikTok, YouTube and Reddit. Profiles, captions and comments also consume calls. [Free catalog](https://monid.ai/tools/sft) |
| X posts | Limited public index only after a $0 check. Advanced searches, individual posts, articles and extended replies require separate quotes |
| Douyin | **Douyin chart** covers 24 hours. **Search Douyin videos** uses a separate paid keyword search with no follower cap. Missing metrics display as `N/A`. Confirm details and transcripts separately |
| RedNote | **Find notes** shows likes, saves and comments. Without views, ratios are unavailable. Preserve URL parameters |

Check the endpoint, price, quantity and maximum cost before selecting **Confirm & pay**. A changed price stops execution. Empty ordinary keyword searches can be quoted again. Successful empty follower ranges are cached to avoid repeat charges. Check the ledger even if there are no results.

## Privacy and source

Your key stays in the current tab session. Requests pass through your local service or the hosted Cloudflare Worker to Monid. The proxy code does not log the key. Never paste keys into commands, issues or screenshots. Bookmarks, history and bills stay in the browser and can differ by origin, port, device and key. Clear site data on shared computers.

[Build from source](./docs/development.md) · [Cloudflare deployment](./docs/cloudflare.md) · [MIT license](./LICENSE)
