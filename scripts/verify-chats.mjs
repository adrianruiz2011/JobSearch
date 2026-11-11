import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ARTIFACT_PATH = "/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052/verified_chats_connected_live.png";

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,920"],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 920 });

  await page.goto("http://10.0.0.132:3000", { waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 1000));

  // Log in with primary_user and PIN 2026
  await page.evaluate(() => {
    const idInput = document.getElementById("login-identifier");
    const secInput = document.getElementById("login-secret");
    if (idInput && secInput) {
      idInput.value = "primary_user";
      secInput.value = "2026";
      if (typeof window.handleLoginSubmit === "function") {
        window.handleLoginSubmit();
      }
    }
  });

  await new Promise((r) => setTimeout(r, 2000));

  // Switch to Chats tab
  await page.evaluate(() => {
    if (typeof window.switchMenuTab === "function") {
      window.switchMenuTab("chats");
    }
  });

  await new Promise((r) => setTimeout(r, 2500));

  await page.screenshot({ path: ARTIFACT_PATH, fullPage: false });
  console.log("Screenshot saved to", ARTIFACT_PATH);

  await browser.close();
}

main().catch(console.error);
