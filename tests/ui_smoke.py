"""Optional UI smoke test. All API requests are intercepted in a fresh browser context."""
import json
import os
import time
from playwright.sync_api import sync_playwright

def main():
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel=os.getenv("CHROME_CHANNEL","chrome"), headless=True)
        page = browser.new_page(viewport={"width":1440,"height":900})
        page.set_default_timeout(8000)
        errors, runs = [], []
        page.on("pageerror", lambda err: errors.append(str(err)))
        def mock(route):
            r = route.request
            action = r.url.rsplit("/",1)[1]
            data = r.post_data_json if r.method=="POST" else {}
            if action=="connect":
                return route.fulfill(json={"workspace":"legacy","scope":"a" if r.headers.get("x-monid-key")=="test-only-alpha" else "b"})
            if action=="catalog":
                return route.fulfill(json={"catalog":[]})
            if action=="quote":
                return route.fulfill(json={"quote":{"job":data["job"],"route":"test-price","provider":"test-only","endpoint":"/isolated-search","micros":1880,"per":"page","approx":20,"expires":int(time.time()*1000)+120000}})
            if action=="run":
                runs.append(data["job"])
                p = data["job"].split(".")[0]
                if p in ["douyin","xhs","x"]:
                    assert data["consent"]["confirmed"] is True
                row = {"platform":p,"kind":"post" if p=="xhs" else "video","url":"","title":p+" sample","text":"test","id":"99","handle":"unit","name":"unit","authorId":"123","followers":None if p=="xhs" else 1860,"views":None if p=="xhs" else 238080,"likes":300,"comments":4,"saves":25,"shares":0,"postedAt":"2026-09-01T00:00:00Z","fetchedAt":int(time.time()*1000)}
                return route.fulfill(json={"state":"done","cost":1880,"received":1,"payload":{"items":[row]}})
            return route.abort()
        page.route("**/api/monid/**",mock)
        def click(text):
            page.get_by_text(text,exact=True).filter(visible=True).first.click()
        def css(selector):
            return page.locator(selector).first
        def tab(name):
            page.get_by_role("button",name=name,exact=True).first.click()
        page.goto(os.getenv("BENCH_URL","http://127.0.0.1:3000/"),wait_until="domcontentloaded")
        css("tbody tr").wait_for()
        assert page.locator("tbody tr").count()==14
        assert page.evaluate("[...document.querySelectorAll('tbody tr')].filter(el=>el.getBoundingClientRect().bottom<=innerHeight).length")>=6
        assert "128.0" in css("tbody .ratio").inner_text()
        # Both limits can fail on the same post. Review does not modify filters or request data.
        report = css(".filter-summary").inner_text()
        assert "共 19 条，5 条未达标" in report and "粉丝数已知 18/19" in report
        assert all(x in report for x in ("仅粉丝超限 2","仅倍数不足 2","两项均不符 1"))
        click("查看未达标 · 不耗额度")
        assert page.locator("tbody tr").count()==5
        assert page.locator("tbody .filter-reason").count()==5
        both=css("tbody tr[data-row='tiktok:preview-13']")
        assert "粉丝 132,900 超过上限 10,000" in both.inner_text()
        assert "爆款倍数低于 10×" in both.inner_text()
        both.locator(".entry").click()
        assert page.locator("#sheet .filter-reason > span").count()==2
        tab("下一条")
        assert page.locator("#sheet .filter-reason > span").count()==1
        page.keyboard.press("Escape")
        tab("卡片视图")
        assert page.locator(".cards article .filter-reason").count()==5
        tab("列表视图")
        click("返回筛选结果")
        assert page.locator("tbody tr").count()==14 and not runs
        css("#search").fill("agent_notes")
        assert "全部 1 条未达标" in css(".filter-summary").inner_text()
        assert page.locator("tbody tr").count()==1
        assert "爆款倍数低于" in css("tbody .filter-reason").inner_text()
        css("#search").fill("")
        assert page.locator("tbody tr").count()==14
        css("tbody .mark").click()
        css("tbody .entry").click()
        tab("下一条")
        assert "麦金塔" in css("dialog .detail-title").inner_text()
        page.keyboard.press("Escape")
        assert page.evaluate("document.activeElement.classList.contains('entry')")
        page.reload()
        css("tbody tr").wait_for()
        css("#navigation .nav-item:nth-child(3)").click()
        assert page.locator("tbody tr").count()==1
        css("#navigation .nav-item").click()
        page.keyboard.press("/")
        page.keyboard.type("RetroLab")
        assert page.locator("tbody tr").count()==1
        page.keyboard.press("Escape")
        tab("卡片视图")
        assert page.locator(".cards article").count()==14
        tab("列表视图")
        css(".filter-group button:nth-child(2)").click()
        css("#pop input").fill("500")
        click("确定")
        assert page.locator("tbody tr").count()==2
        assert page.locator("tbody .ratio").all_inner_texts()==["N/A","N/A"]
        assert "0 条达标" in css("#subhead").inner_text()
        css(".filter-group button:nth-child(2)").click()
        click("10 倍以上")
        for w in (375,414):
            page.set_viewport_size({"width":w,"height":820})
            assert page.evaluate("document.documentElement.scrollWidth===innerWidth")
            click("查看未达标 · 不耗额度")
            assert page.locator(".mobile-rows .filter-reason").count()==5
            assert page.evaluate("document.documentElement.scrollWidth===innerWidth")
            click("返回筛选结果")
            css(".mobile-rows .entry").click()
            page.wait_for_timeout(300)
            assert page.evaluate("document.querySelector('dialog').getBoundingClientRect().width===innerWidth")
            page.keyboard.press("Escape")
        page.set_viewport_size({"width":1440,"height":900})
        assert not runs
        # Simulate v1 credentials, preferences and a pre-existing scan. Never read a real profile.
        page.evaluate("""async()=>{
         localStorage.setItem('blm.key','test-only-alpha')
         localStorage.setItem('blm.workspace','legacy')
         localStorage.setItem('blm.filters',JSON.stringify({cap:5000,multiple:5}))
         const req=indexedDB.open('baoleme-local',1)
         req.onupgradeneeded=()=>{for(const name of ['cache','scans','bills']){const s=req.result.createObjectStore(name,{keyPath:name==='cache'?'key':'id'});if(name!=='cache')s.createIndex('scope','scope')}}
         const db=await new Promise(resolve=>req.onsuccess=()=>resolve(req.result))
         const tx=db.transaction('scans','readwrite')
         const item={id:'prev',platform:'youtube',kind:'video',name:'original',handle:'original',title:'Existing snapshot',text:'',views:20000,followers:100,likes:4,comments:3,fetchedAt:Date.now()-86400000,fullText:'未计时的真实文本',transcript:[]}
         tx.objectStore('scans').put({id:'prev',at:item.fetchedAt,scope:'legacy',keywords:['old'],calls:1,kind:'free',complete:true,items:[item]})
         await new Promise(resolve=>tx.oncomplete=resolve);db.close()
        }""")
        page.reload()
        page.get_by_text("Existing snapshot").filter(visible=True).first.wait_for()
        assert not page.evaluate("localStorage.getItem('blm.key')")
        assert "历史" in css("h1").inner_text()
        assert "5,000" in css(".filter-group").inner_text()
        css("tbody .entry").click()
        assert "开头字幕" in css("#sheet").inner_text()
        assert "00:03" not in css("#sheet").inner_text()
        page.keyboard.press("Escape")
        css("#lower .key").click()
        css(".key-input input").fill("test-only-beta")
        click("保存更换")
        css(".archive-btn").wait_for()
        css(".empty").wait_for()
        assert not page.locator("tbody tr").count()
        tab("抖音")
        css(".tools .primary").click()
        click("查抖音榜")
        css("dialog textarea").fill("one\ntwo\nthree")
        click("核对费用")
        assert "$0.00564" in css(".billing").inner_text()
        click("取消")
        assert not runs
        for platform,cta,job in [("抖音","查抖音榜","douyin.search"),("小红书","搜索笔记","xhs.search")]:
            tab(platform)
            css(".tools .primary").click()
            click("按关键词搜笔记" if platform=="小红书" else cta)
            css("dialog textarea").fill("deterministic")
            click("核对费用")
            click("确认付费并执行")
            css("tbody .entry").wait_for()
            assert runs[-1]==job
            assert ("128.0" in css("tbody").inner_text())==(platform=="抖音")
            if platform=="小红书":
                assert "25" in css("tbody").inner_text()
            css("tbody .mark").click()
        assert len(runs)==2
        page.reload()
        css(".archive-btn").wait_for()
        css(".quota").click()
        assert "$0.00376" in css(".bill-head").inner_text()
        page.keyboard.press("Escape")
        css("#lower .key").click()
        css(".key-input input").fill("test-only-alpha")
        click("保存更换")
        page.get_by_text("Existing snapshot").filter(visible=True).first.wait_for()
        assert css(".nav-item .count").inner_text()=="0"
        assert len(runs)==2 and not errors, errors
        print("UI checks passed. No upstream requests. Two intercepted local run fixtures.")
        browser.close()

if __name__=="__main__":
    main()
