"""Browser regression for server-side creator filters. Upstream traffic is intercepted."""
import os
import time
from playwright.sync_api import sync_playwright, expect


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.getenv("CHROME_CHANNEL","chrome"), headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.set_default_timeout(6500)
        errors, requests = [], []
        page.on("pageerror", lambda err: errors.append(str(err)))

        def fake(route):
            req = route.request
            action = req.url.split("/")[-1]
            if action == "connect":
                return route.fulfill(json={"workspace": "isolated", "scope": "creator-test"})
            if action == "catalog":
                return route.fulfill(json={"catalog": []})
            args = req.post_data_json
            job = args['job']
            p = job.split('.')[0]
            social = p in ['tiktok', 'youtube']
            now = int(time.time() * 1000)
            if action == "quote":
                q = {"job":job, "provider":"leewou" if social else "everyinfra", "endpoint":"/test",
                     "route":"fixture", "micros":2000, "per":"page", "approx":None if social else 20,
                     "expires":now + 120000}
                if social or p == "douyin":
                    q["unit"] = "creator" if social else "block20"
                return route.fulfill(json={"quote":q})
            if action != "run":
                return route.abort()
            requests.append(args)
            if job.endswith(".history"):
                assert "consent" not in args and social
            else:
                auth = args["consent"]
                assert auth["confirmed"] and auth["target"] == args["target"] and auth["quote"]["job"] == job
                for k in ("take","minFans","maxFans","band"):
                    assert args.get(k) == auth.get(k)
            if job.endswith(".creators"):
                key = args.get("band","unit")
                payload = {"creators": [{"id":"UC-test-" + key, "handle":"creator", "name":"Test creator",
                    "url":"", "platform":p, "followers":4200}]}
            else:
                payload = {"items":[{"platform":p, "id":"video1", "kind":"post" if p=="xhs" else "video",
                    "url":"", "title":p+" work", "authorId":"", "handle":"", "name":"", "text":"",
                    "followers":None, "views":None if p=="xhs" else 63000, "likes":110, "comments":8,
                    "shares":3, "postedAt":None, "fetchedAt":now}]}
            return route.fulfill(json={"state":"done", "payload":payload, "received":1, "cost":0 if job.endswith(".history") else 2000})

        page.route("**/api/monid/**",fake)
        def click(name):
            page.get_by_role("button",name=name,exact=True).first.click()

        def finder():
            page.locator(".creator-entry").click()
            page.locator("dialog .creator-finder").wait_for()

        page.goto(os.getenv("BENCH_URL","http://127.0.0.1:3000/"),wait_until="domcontentloaded")
        page.locator("tbody tr").first.wait_for()
        click("YouTube")
        page.locator("#lower .key").click()
        page.locator(".key-input input").fill("test-only-user")
        click("保存并接入")
        page.locator(".archive-btn").wait_for()
        page.locator("#search").fill("unit")
        finder()
        expect(page.locator(".creator-fields select").first).to_have_value("youtube")
        page.get_by_label("粉丝上限",exact=True).fill("7500")
        expect(page.get_by_role("button",name="核对费用")).to_be_disabled()
        page.get_by_label("粉丝上限",exact=True).fill("10000")
        page.get_by_label("粉丝下限",exact=True).fill("1000")
        page.get_by_label("最多作者数",exact=True).select_option("3")
        click("核对费用")
        expect(page.locator(".billing")).to_contain_text("$0.0060")
        expect(page.locator(".target")).to_contain_text("1,000 – 10,000")
        click("取消")
        assert not requests
        click("核对费用")
        click("确认付费并执行")
        expect(page.locator(".creator-result")).to_have_count(1)
        assert len(requests)==1 and requests[0]["job"]=="youtube.creators"
        assert (requests[0]["minFans"],requests[0]["maxFans"],requests[0]["take"]) == (1000,10000,3)
        click("核对费用")
        expect(page.locator(".creator-report")).to_contain_text("复用 1 次")
        click("看作品 · 免费 $0.00")
        expect(page.locator("tbody")).to_contain_text("15.0×")
        assert len(requests)==2 and requests[-1]["job"]=="youtube.history"
        page.reload()
        page.locator(".archive-btn").wait_for()
        finder()
        page.locator(".creator-recent summary").click()
        page.locator(".creator-recent button").first.click()
        expect(page.locator(".creator-result")).to_have_count(1)
        assert len(requests)==2
        page.keyboard.press("Escape")
        click("X 图文")
        expect(page.locator(".creator-entry")).to_have_count(0)
        for platform,site,bands in [
            ("抖音","douyin",["under_1k","1k_to_10k"]),
            ("小红书","xhs",["under_100","100_to_1k","1k_to_10k"])]:
            click(platform)
            page.locator("#search").fill("local")
            finder()
            n=len(requests)
            click("核对费用")
            expect(page.locator("dialog .target")).to_have_count(len(bands))
            assert len(requests)==n
            click("确认付费并执行")
            expect(page.locator(".creator-result")).to_have_count(len(bands))
            assert [item["band"] for item in requests[n:]]==bands
            assert all(item["job"] == site+".creators" for item in requests[n:])
            click("看作品 · 查价")
            click("取消")
            assert len(requests)==n+len(bands)
            if site=="xhs":
                finder()
                click("核对费用")
                expect(page.locator(".creator-result")).to_have_count(3)
                click("看作品 · 查价")
                click("确认付费并执行")
                expect(page.locator("tbody")).to_contain_text("xhs work")
                assert requests[-1]["job"]=="xhs.creatorPosts" and len(requests)==n+4
        assert not errors, errors
        browser.close()
        print("PASS. Server ranges, cache isolation, independent consent and selected-author works.")


if __name__=="__main__":
    main()
