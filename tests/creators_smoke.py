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
                if job.endswith(".creators") and (social or p == "douyin"):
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
                for k in ("take","minFans","maxFans","band","criteria"):
                    assert args.get(k) == auth.get(k)
            if job.endswith(".creators"):
                payload = {"creators": [{"id":"UC-test","handle":"creator","name":"Test creator",
                    "url":"", "platform":p, "followers":2000},
                    {"id":"over","handle":"large","name":"Large account","url":"", "platform":p, "followers":7900},
                    {"id":"over2","handle":"large2","name":"Large account","url":"", "platform":p, "followers":99999}]}
                if args["target"]=="early":
                    payload["creators"]=[{"id":"short-"+str(i), "handle":"short"+str(i),"url":"",
                        "name":"short","platform":p,"followers":100+i} for i in range(5)]
            else:
                vals = [None] if p=="xhs" else [10000,9999,None]
                payload = {"items":[{"platform":p, "id":"video"+str(i), "kind":"post" if p=="xhs" else "video",
                    "url":"", "title":p+" work "+str(i), "authorId":"", "handle":"", "name":"", "text":"",
                    "followers":None, "views":v, "likes":110, "comments":8,
                    "shares":3, "postedAt":None, "fetchedAt":now} for i,v in enumerate(vals)]}
            return route.fulfill(json={"state":"done", "payload":payload, "received":1, "cost":0 if job.endswith(".history") else 2000})

        page.route("**/api/monid/**",fake)
        def click(name):
            page.get_by_role("button",name=name,exact=True).first.click()

        def review():
            page.locator(".tools .primary").click()
            page.locator("dialog .review-total").wait_for()
        def confirm():
            page.locator("dialog .actions .primary").filter(has_text="确认付费并执行").click()
        def threshold(label, value):
            page.locator(".filter-group .filter").filter(has_text=label).first.click()
            page.locator(".input-line input").fill(value)
            page.locator(".input-line button").click()
        def done():
            page.locator("dialog").wait_for(state="detached")
            page.locator("tbody .entry").first.wait_for()
        page.goto(os.getenv("BENCH_URL","http://127.0.0.1:3000/"),wait_until="domcontentloaded")
        page.locator("tbody tr").first.wait_for()
        click("YouTube")
        page.locator("#lower .key").click()
        page.locator(".key-input input").fill("test-only-user")
        click("保存并接入")
        page.locator(".archive-btn").wait_for()
        page.locator("#search").fill("unit")
        assert not page.locator(".creator-entry").count()
        # Use only the existing two dropdowns. Never select a second platform or an author.
        threshold("粉丝","7500")
        page.locator(".filter-group .filter").filter(has_text="倍数").first.click()
        click("5 倍以上")
        assert not requests
        page.locator("#search").press("Enter")
        expect(page.locator(".review-limits")).to_contain_text("7,500")
        expect(page.locator(".review-limits")).to_contain_text("5×")
        expect(page.locator(".review-total")).to_contain_text("$0.0100")
        expect(page.locator(".review-lines")).to_contain_text("0 – 10,000")
        assert not page.locator("dialog input,dialog select").count()
        page.keyboard.press("Escape")
        assert not requests
        review()
        confirm()
        done()
        assert [r["job"] for r in requests] == ["youtube.creators","youtube.history"],requests
        assert requests[0]["criteria"]=={"maxFollowers":7500,"minMultiple":5}
        assert requests[0]["maxFans"]==10000 and requests[1]["criteria"]["author"]["followers"]==2000
        assert all(r["criteria"]["minMultiple"]==5 and r["criteria"]["maxFollowers"]==7500 for r in requests)
        expect(page.locator("tbody")).to_contain_text("youtube work 0")
        expect(page.locator("tbody")).not_to_contain_text("youtube work 1")
        expect(page.locator("tbody")).to_contain_text("N/A")
        page.locator(".filter-summary button").filter(has_text="查看未达标").click()
        expect(page.locator("tbody")).to_contain_text("youtube work 1")
        threshold("倍数","4.99")
        expect(page.locator("tbody tr")).to_have_count(3)
        page.locator("#search").fill("unit")
        review()
        expect(page.locator(".review-total")).to_contain_text("$0.0000")
        page.locator("dialog .actions .primary").click()
        done()
        assert len(requests)==2
        # Custom ratio, exact cap, and deduplication across intersecting bands.
        for platform, jobs in [("抖音",2),("小红书",3)]:
            click(platform)
            page.locator("#search").fill("unit")
            before=len(requests)
            review()
            if platform=="小红书":
                expect(page.locator(".review-limits")).not_to_contain_text("倍数")
            else:
                expect(page.locator(".review-limits")).to_contain_text("4.99×")
            confirm()
            expect(page.get_by_role("dialog",name="确认读取近期作品")).to_be_visible()
            expect(page.locator(".review-total")).to_contain_text("$0.0020")
            assert len(requests)==before+jobs
            assert all(r["job"].endswith(".creators") for r in requests[before:])
            confirm()
            done()
            assert len(requests)==before+jobs+1 and requests[-1]["job"].endswith(".creatorPosts")
            assert all(r["criteria"]["minMultiple"]==(4.99 if platform=="抖音" else None)
                       and r["criteria"]["maxFollowers"]==7500 for r in requests[before:])
        click("抖音")
        page.locator("#search").fill("early")
        before=len(requests)
        review()
        confirm()
        expect(page.get_by_role("dialog",name="确认读取近期作品")).to_be_visible()
        assert len(requests)==before+1 and requests[-1]["band"]=="under_1k"
        page.keyboard.press("Escape")
        review()
        expect(page.locator(".review-total")).to_contain_text("$0.0000")
        page.keyboard.press("Escape")
        assert len(requests)==before+1
        click("TikTok")
        page.locator("#search").fill("unit")
        page.set_viewport_size({"width":375, "height":820})
        review()
        assert page.locator("dialog").evaluate("e => e.scrollWidth <= e.clientWidth")
        confirm()
        page.locator("dialog").wait_for(state="detached")
        assert [r["job"] for r in requests[-2:]] == ["tiktok.creators","tiktok.history"]
        assert requests[-1]["target"]=="creator"
        assert not errors,errors
        browser.close()
        print("PASS. Integrated thresholds, Enter, payment gates, provider ranges, exact ratios, cache and mobile.")

if __name__=="__main__":
    main()
