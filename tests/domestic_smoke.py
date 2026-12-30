"""Exercise real browser navigation with locally intercepted, isolated fixtures only."""
import os
import time
from playwright.sync_api import sync_playwright, expect


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.getenv("CHROME_CHANNEL", "chrome"), headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.set_default_timeout(6500)
        runs, errors = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def intercept(route):
            req = route.request
            action = req.url.rsplit("/", 1)[1]
            if action == "catalog":
                return route.fulfill(json={"catalog": []})
            if action == "connect":
                return route.fulfill(json={"workspace": "test", "scope": "isolated"})
            body = req.post_data_json
            job = body["job"]
            now = int(time.time() * 1000)
            if action == "quote":
                return route.fulfill(json={"quote": {"job": job, "provider": "local", "route": "test",
                    "endpoint": "/test", "micros": 2000, "per": "page", "approx": None, "expires": now + 120000}})
            if action != "run":
                return route.abort()
            target = body["target"]
            runs.append((job, target))
            if job.startswith(("douyin.", "xhs.")):
                consent = body["consent"]
                assert consent["confirmed"] and consent["quote"]["job"] == job and consent["target"] == target
            if job == "douyin.search":
                return route.fulfill(json={"state": "failed", "http": 503, "cost": 0, "retryAfter": 3600,
                    "error": "供应商容量不足，未取得搜索结果。"})
            p = job.split(".")[0]
            row = {"platform": p, "id": "unit123", "kind": "video" if p != "xhs" else "post", "authorId": "101",
                   "name": "test", "handle": "unit", "url": "", "title": p+" result", "text": "",
                   "followers": None, "views": None if p == "xhs" else 49200, "likes": 9, "saves": 8,
                   "comments": 7, "shares": 0, "postedAt": None, "fetchedAt": now}
            rows = [] if target == "empty" else [row]
            if job == "x.index":
                rows = [{**row, "followers": 62000, "views": 4000000}]
                if "after:" in target:
                    rows.append({**row, "id": "small", "followers": 1000, "views": 2000, "title": "small result"})
            return route.fulfill(json={"state": "done", "cost": 0 if p == "x" else 2000,
                "payload": {"items": rows}, "received": len(rows)})

        page.route("**/api/monid/**", intercept)
        def click(name):
            page.get_by_role("button", name=name, exact=True).first.click()

        page.goto(os.getenv("BENCH_URL", "http://127.0.0.1:3000/"), wait_until="domcontentloaded")
        page.locator("tbody tr").first.wait_for()
        page.locator("#lower .key").click()
        page.locator(".key-input input").fill("test-only-local")
        click("保存并接入")
        page.locator(".archive-btn").wait_for()
        search = page.locator("#search")
        click("抖音")
        search.fill("sample")
        search.press("Enter")
        click("查抖音榜")
        expect(page.locator("dialog textarea")).to_have_value("sample")
        click("核对费用")
        click("取消")
        assert not runs
        search.press("Enter")
        click("查抖音榜")
        click("核对费用")
        click("确认付费并执行")
        expect(page.locator(".feedback").last).to_contain_text("容量不足")
        expect(page.locator(".feedback").last).to_contain_text("$0.0000")
        expect(page.locator(".feedback").last).to_contain_text("重试")
        click("搜抖音视频 · 按次付费")
        click("核对费用")
        assert len(runs) == 1
        click("确认付费并执行")
        expect(page.locator("tbody")).to_contain_text("douyin result")
        expect(page.locator("tbody")).to_contain_text("N/A")
        click("小红书")
        search.fill("red")
        expect(page.locator(".empty")).to_contain_text("当前本地列表")
        search.press("Enter")
        click("按关键词搜笔记")
        click("核对费用")
        assert len(runs) == 2
        click("确认付费并执行")
        expect(page.locator("tbody")).to_contain_text("xhs result")
        click("抖音")
        expect(page.locator("tbody")).to_contain_text("douyin result")
        click("小红书")
        expect(page.locator("tbody")).to_contain_text("xhs result")
        page.locator(".tools .primary").click()
        click("按关键词搜笔记")
        page.locator("dialog textarea").fill("empty")
        click("核对费用")
        click("确认付费并执行")
        expect(page.locator(".feedback").last).to_contain_text("返回 0 条")
        expect(page.locator("tbody")).to_contain_text("xhs result")
        page.locator(".tools .primary").click()
        click("按关键词搜笔记")
        page.locator("dialog textarea").fill("empty")
        click("核对费用")
        click("取消")
        assert runs == [("douyin.search","sample"), ("douyin.keyword.search","sample"),
                        ("xhs.search","red"), ("xhs.search","empty")]
        click("今日爆款")
        click("X 图文")
        search.fill("index")
        click("查公开索引")
        expect(page.locator(".filter-insight")).to_contain_text("最低 62,000 粉")
        expect(page.locator(".filter-insight")).to_contain_text("有 0 条")
        click("搜 X 近 7 天")
        expect(page.locator(".filter-insight")).to_contain_text("最低 1,000 粉")
        click("只看粉丝上限内")
        expect(page.locator("tbody tr")).to_have_count(1)
        expect(page.locator("tbody")).to_contain_text("small result")
        click("退出低粉视图")
        expect(page.locator("tbody tr")).to_have_count(2)
        assert len(runs) == 6 and runs[-1][0] == "x.index" and "after:" in runs[-1][1]
        assert not errors, errors
        browser.close()
        print("PASS. Domestic searches, consent, cooldown, cached snapshots, low-follower view and X date filtering.")


if __name__ == "__main__":
    main()
