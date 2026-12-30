# All Monid calls in this smoke test are intercepted locally.
import os
import time
from playwright.sync_api import sync_playwright

def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.getenv("CHROME_CHANNEL","chrome"), headless=True)
        page = browser.new_page(viewport={"width":1440,"height":900})
        page.set_default_timeout(5500)
        errors, runs, quotes, held = [], [], [], []
        page.on("pageerror", lambda err: errors.append(str(err)))
        def mock(route):
            req = route.request
            action = req.url.rsplit("/",1)[1]
            args = req.post_data_json if req.method == "POST" else {}
            if action == "connect":
                return route.fulfill(json={"workspace":"isolated","scope":"test"})
            if action == "catalog":
                return route.fulfill(json={"catalog":[]})
            job = args.get("job")
            if action == "quote":
                if not job.endswith(".creators"):
                    quotes.append(job)
                return route.fulfill(json={"quote":{"job":job,"provider":"test","endpoint":"/test",
                    "route":"intercepted","micros":1500,"per":"page","approx":None,
                    "expires":int(time.time()*1000)+120000}})
            if action != "run":
                return route.abort()
            if job in ("youtube.search","youtube.paid.search"):
                assert args["criteria"] == {"maxFollowers":10000, "minMultiple":10}
                if "consent" in args:
                    assert args["consent"]["criteria"] == args["criteria"]
            runs.append((job,args["target"]))
            if args["target"] == "switch-test":
                held.append(route)
                return
            if ".paid." not in job:
                assert "consent" not in args
                return route.fulfill(status=429,json={"error":"rate limited","quota":{"retryAfter":120}})
            assert args["consent"]["confirmed"] and args["consent"]["target"] == args["target"]
            assert args["consent"]["quote"]["job"] == job
            item = {"platform":"youtube","kind":"video","title":"No follower data","id":"abcde123456",
                    "url":"https://www.youtube.com/watch?v=abcde123456","text":"","name":"Test",
                    "authorId":"channel_name","handle":"test","views":12345,"likes":30,"comments":4,
                    "followers":None,"shares":0,"postedAt":"2026-01-01T00:00:00Z","fetchedAt":int(time.time()*1000)}
            return route.fulfill(json={"state":"done","cost":1500,"payload":{"items":[item]}})
        page.route("**/api/monid/**", mock)
        def button(name):
            page.get_by_role("button",name=name,exact=True).first.click()
        def choose():
            modal = page.get_by_role("dialog",name="免费额度暂不可用，是否付费继续？")
            modal.wait_for()
            return modal
        def update():
            btn = page.locator(".tools .primary")
            integrated = "搜索爆款" in btn.inner_text()
            btn.click()
            if integrated:
                page.locator("dialog:has(.search-review) .actions button").first.click()
        page.goto(os.getenv("BENCH_URL","http://127.0.0.1:3000/"), wait_until="domcontentloaded")
        page.locator("tbody tr").first.wait_for()
        button("YouTube")
        page.locator("#search").fill("switch-test")
        page.locator("#lower .key").click()
        page.locator(".key-input input").fill("test-only-local")
        button("保存并接入")
        page.locator(".archive-btn").wait_for()
        assert page.get_by_role("button",name="YouTube",exact=True).get_attribute("aria-pressed") == "true"
        assert page.locator("#search").input_value()=="switch-test"
        with page.expect_request("**/api/monid/run"):
            update()
        button("TikTok")
        assert runs == [("youtube.search","switch-test")]
        held.pop().fulfill(json={"state":"done","cost":0,"payload":{"items":[{
            "platform":"youtube","kind":"video","id":"abcde123457","title":"Paused","handle":"test",
            "url":"","text":"","name":"Test","authorId":"test","views":1000,"followers":None,
            "comments":2,"shares":0,"likes":14,"postedAt":None,"fetchedAt":int(time.time()*1000)
        }]}})
        page.get_by_text("已暂停，保留现有结果。",exact=False).first.wait_for()
        assert runs == [("youtube.search","switch-test")] and not quotes
        runs.clear()
        button("YouTube")
        page.locator("#search").fill("video-term")
        assert not runs
        update()
        assert "YouTube" in choose().inner_text()
        assert runs == [("youtube.search","video-term")] and not quotes
        button("等待免费恢复")
        update()
        choose()
        button("查看付费报价")
        page.locator(".billing").wait_for()
        assert "$0.0015" in page.locator(".billing").inner_text()
        assert len(runs) == 1 and quotes == ["youtube.paid.search"]
        button("取消")
        update()
        choose()
        button("查看付费报价")
        button("确认付费并执行")
        page.locator("tbody .entry").first.wait_for()
        assert runs == [("youtube.search","video-term"),("youtube.paid.search","video-term")]
        assert "0 条达标 · 1 条待核实" in page.locator("#subhead").inner_text()
        assert page.locator("tbody .ratio").inner_text() == "N/A"
        assert "N/A" in page.locator("tbody .c-fans").inner_text()
        button("卡片视图")
        assert "N/A" in page.locator(".cards article .stats").inner_text()
        button("列表视图")
        page.reload()
        page.locator("tbody .entry").first.wait_for()
        page.locator("#search").fill("video-term")
        assert page.get_by_role("button",name="YouTube",exact=True).get_attribute("aria-pressed") == "true"
        page.locator("tbody .entry").first.click()
        assert "N/A" in page.locator("#sheet .metrics").inner_text()
        for text in ["获取字幕","频道资料","近期作品","读取评论"]:
            page.locator("#sheet .task-row button").filter(has_text=text).first.click()
            assert "YouTube" in choose().inner_text()
            button("等待免费恢复")
        page.keyboard.press("Escape")
        assert len(runs)==2 and len(quotes)==2
        for name,expected in [("TikTok","TikTok"),("X 图文","X"),("Reddit 热帖","Reddit")]:
            button(name)
            page.locator("#search").fill("next")
            update()
            modal = choose()
            assert expected in modal.inner_text() and "YouTube" not in modal.inner_text()
            button("等待免费恢复")
        assert len(runs)==2 and len(quotes)==2 and not errors, (runs,quotes,errors)
        print("PASS selection before connect, switching during scan, scoped search, 429, wait, cancel, one confirmed run, N/A, reload, 4 details and 3 other platforms.")
        browser.close()

if __name__ == "__main__":
    main()
