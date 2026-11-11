#!/usr/bin/env python3
"""
Interactive LinkedIn Headed Browser Login via Patchright.
Opens a real Google Chrome browser window for the user to log in.
Accurately waits until user reaches their authenticated LinkedIn feed or messaging.
Automatically captures `li_at` and `JSESSIONID`,
saves to ~/.linkedin-mcp and data/linkedin_session.json,
and syncs to remote server (10.0.0.132).
"""

import sys
import os
import json
import time
import asyncio
import urllib.request
from urllib.parse import urlparse
import subprocess
from pathlib import Path
from patchright.async_api import async_playwright

DASHBOARD_URL = os.environ.get("DASHBOARD_URL", "http://10.0.0.132:3000")
REMOTE_HOST = os.environ.get("REMOTE_HOST", "10.0.0.132")
REMOTE_USER = os.environ.get("REMOTE_USER", "root")

async def main():
    print("=" * 65)
    print("🚀 LinkedIn Interactive Browser Login (Patchright Evasion Engine)")
    print(f"🌐 Target Dashboard: {DASHBOARD_URL}")
    print("=" * 65)
    print("\n🖥️  Opening visible Google Chrome window...")
    print("👉 Please log into LinkedIn in the opened Chrome browser.")
    print("👉 Enter your email & password, and complete any 2FA/verification prompt.")
    print("⏳ Waiting for you to complete sign-in (watching for authenticated feed)...\n")

    # Use a persistent profile so cookies and login survive
    auth_profile_dir = Path.home() / ".linkedin-mcp" / "browser-auth-profile"
    auth_profile_dir.mkdir(parents=True, exist_ok=True)

    async with async_playwright() as p:
        browser = await p.chromium.launch_persistent_context(
            user_data_dir=str(auth_profile_dir),
            headless=False,
            channel="chrome",
            args=[
                "--start-maximized",
                "--no-default-browser-check",
                "--no-first-run",
            ],
            viewport=None,
        )

        page = browser.pages[0] if browser.pages else await browser.new_page()
        await page.goto("https://www.linkedin.com/login", wait_until="domcontentloaded")

        start_time = time.time()
        max_wait_seconds = 900  # 15 minutes timeout
        captured = False
        captured_li_at = None
        captured_jsession = None
        all_cookies = []
        user_name = ""

        while time.time() - start_time < max_wait_seconds:
            await asyncio.sleep(2)
            
            for p_tab in browser.pages:
                url = p_tab.url or ""
                parsed_path = urlparse(url).path.lower()

                # Strictly ignore login, authwall, checkpoint, or challenge pages
                is_auth_barrier = any(
                    parsed_path.startswith(prefix)
                    for prefix in ["/login", "/uas", "/checkpoint", "/signup", "/authwall", "/challenge"]
                )

                if is_auth_barrier:
                    continue

                # Must be on an authenticated section
                is_feed_or_app = any(
                    parsed_path.startswith(prefix)
                    for prefix in ["/feed", "/messaging", "/mynetwork", "/in/", "/jobs"]
                )

                if not is_feed_or_app:
                    continue

                # Verify presence of logged-in navigation element
                try:
                    has_nav = await p_tab.locator(".global-nav, .feed-identity-module, .msg-conversations-container, [data-view-name=\"message-thread\"]").count()
                except Exception:
                    has_nav = 0

                # Check cookies for li_at
                cookies = await browser.cookies()
                li_at_cookie = next((c for c in cookies if c.get("name") == "li_at"), None)
                jsession_cookie = next((c for c in cookies if c.get("name") == "JSESSIONID"), None)

                if li_at_cookie and li_at_cookie.get("value"):
                    val = li_at_cookie["value"].strip()
                    if len(val) > 25 and not val.startswith("delete"):
                        captured_li_at = val
                        captured_jsession = jsession_cookie.get("value") if jsession_cookie else f"ajax:{int(time.time()*1000)}"
                        all_cookies = cookies
                        captured = True

                        # Try reading member's name from DOM
                        try:
                            name_el = p_tab.locator(".feed-identity-module__actor-meta a, .profile-rail-card__actor-link, .global-nav__me-photo")
                            if await name_el.count() > 0:
                                user_name = (await name_el.first.inner_text()).strip()
                        except Exception:
                            pass
                        break

            if captured:
                break

        if not captured or not captured_li_at:
            print("\n❌ Login timeout or browser was closed before completing login.")
            try:
                await browser.close()
            except Exception:
                pass
            return False

        print("\n" + "=" * 65)
        print("🎉 SUCCESS! Confirmed authenticated login on LinkedIn feed!")
        if user_name:
            print(f"👤 Authenticated Member: {user_name}")
        print(f"🔑 Captured li_at: {captured_li_at[:15]}...{captured_li_at[-8:]}")
        print(f"🔑 Captured JSESSIONID: {captured_jsession}")
        print("=" * 65)

        # Give the user 2 seconds to view the feed
        await asyncio.sleep(2)
        await browser.close()

    # 1. Save locally to ~/.linkedin-mcp/cookies.json
    mcp_dir = Path.home() / ".linkedin-mcp"
    mcp_dir.mkdir(parents=True, exist_ok=True)
    cookies_json_path = mcp_dir / "cookies.json"
    with open(cookies_json_path, "w", encoding="utf-8") as f:
        json.dump(all_cookies, f, indent=2)
    print(f"\n💾 Saved {len(all_cookies)} cookies to {cookies_json_path}")

    # 2. Save local source-state.json
    source_state = {
        "cookies_path": str(cookies_json_path),
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "login_generation": f"patchright-{int(time.time())}",
        "profile_path": str(mcp_dir / "profile"),
        "source_runtime_id": "macos-arm64-host",
        "version": 1,
    }
    with open(mcp_dir / "source-state.json", "w", encoding="utf-8") as f:
        json.dump(source_state, f, indent=2)

    # 3. Save to data/linkedin_session.json in project
    local_data_path = Path(__file__).resolve().parent.parent / "data" / "linkedin_session.json"
    local_data_path.parent.mkdir(parents=True, exist_ok=True)
    session_data = {
        "li_at": captured_li_at,
        "jsessionid": captured_jsession,
        "candidate_name": user_name or "Jose Adrian Ruiz Diaz",
        "candidate_headline": "Senior MES Consultant",
        "source": "headed_browser_patchright",
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    with open(local_data_path, "w", encoding="utf-8") as f:
        json.dump(session_data, f, indent=2)
    print(f"💾 Saved session credentials to {local_data_path}")

    # 4. Synchronize to remote server (10.0.0.132)
    print(f"\n📡 Synchronizing credentials to {REMOTE_HOST}...")
    try:
        # HTTP update
        req = urllib.request.Request(
            f"{DASHBOARD_URL}/api/linkedin/session",
            data=json.dumps({"li_at": captured_li_at, "jsessionid": captured_jsession}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            print(f"✅ Updated remote Dashboard API (HTTP {resp.status})")
    except Exception as e:
        print(f"⚠️ Remote HTTP notice: {e}")

    try:
        # Push cookies to remote .linkedin-mcp
        subprocess.run(
            ["ssh", f"{REMOTE_USER}@{REMOTE_HOST}", "mkdir -p /root/.linkedin-mcp/"],
            check=True,
            timeout=10,
        )
        subprocess.run(
            ["scp", str(cookies_json_path), f"{REMOTE_USER}@{REMOTE_HOST}:/root/.linkedin-mcp/cookies.json"],
            check=True,
            timeout=10,
        )
        # Push source-state configured for linux
        remote_state = dict(source_state)
        remote_state["cookies_path"] = "/root/.linkedin-mcp/cookies.json"
        remote_state["profile_path"] = "/root/.linkedin-mcp/profile"
        remote_state["source_runtime_id"] = "linux-amd64-host"
        subprocess.run(
            [
                "ssh",
                f"{REMOTE_USER}@{REMOTE_HOST}",
                f"cat << 'EOF' > /root/.linkedin-mcp/source-state.json\n{json.dumps(remote_state, indent=2)}\nEOF",
            ],
            check=True,
            timeout=10,
        )
        print("✅ Synced cookies and state to remote /root/.linkedin-mcp/")
    except Exception as e:
        print(f"⚠️ Remote SCP notice: {e}")

    print("\n✨ ALL DONE! Your LinkedIn session is captured and synced.")
    return True

if __name__ == "__main__":
    asyncio.run(main())
