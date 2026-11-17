import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ARTIFACT_DIR = "/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052";

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,920"],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 920 });

  // Clear any cookies so login modal appears fresh
  const client = await page.target().createCDPSession();
  await client.send("Network.clearBrowserCookies");

  console.log("Navigating to http://10.0.0.132:3000...");
  await page.goto("http://10.0.0.132:3000", { waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 1200));

  // 1. Capture clean login screen
  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_clean_login_modal.png`,
    fullPage: false,
  });
  console.log("Captured verified_clean_login_modal.png");

  // 2. Click "Change PIN / Password?" link
  await page.evaluate(() => {
    if (window.openChangePasswordModal) {
      window.openChangePasswordModal('primary_user');
    }
  });
  await new Promise((r) => setTimeout(r, 600));

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_change_password_modal.png`,
    fullPage: false,
  });
  console.log("Captured verified_change_password_modal.png");

  // 3. Test changing password validation: enter wrong current PIN
  await page.evaluate(async () => {
    const cur = document.getElementById("change-pwd-current");
    const nw = document.getElementById("change-pwd-new");
    const conf = document.getElementById("change-pwd-confirm");
    if (cur) cur.value = "wrong_pin";
    if (nw) nw.value = "newpass123";
    if (conf) conf.value = "newpass123";
    await window.submitChangePassword();
  });
  await new Promise((r) => setTimeout(r, 600));

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_change_password_validation_error.png`,
    fullPage: false,
  });
  console.log("Captured verified_change_password_validation_error.png");

  // 4. Test quick-fill example on login modal
  await page.evaluate(() => {
    window.closeChangePasswordModal();
    window.fillLoginExample("primary_user", "2026");
  });
  await new Promise((r) => setTimeout(r, 600));

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_quick_fill_admin_example.png`,
    fullPage: false,
  });
  console.log("Captured verified_quick_fill_admin_example.png");

  await browser.close();
  console.log("All UI verification screenshots captured successfully!");
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});

