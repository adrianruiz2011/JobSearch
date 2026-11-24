import puppeteer from "puppeteer-core";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ARTIFACT_DIR = "/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052";

async function verifyUiFilename() {
  console.log("Launching Chrome...");
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,920"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });

    console.log("Navigating to http://10.0.0.132:3000/#jobs...");
    await page.goto("http://10.0.0.132:3000/#jobs", { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 1000));

    // Log in with primary_user credentials
    console.log("Logging in via API...");
    const loginOk = await page.evaluate(async () => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: 'primary_user', secret: '2026' })
        });
        const data = await res.json();
        return data.success;
      } catch (e) {
        return false;
      }
    });
    console.log("Login success:", loginOk);

    // Reload page to boot cleanly with session
    await page.goto("http://10.0.0.132:3000/#jobs", { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 2000));

    console.log("Opening Tailor modal for job 4476926836 (General Motors)...");
    await page.evaluate(() => {
      window.openTailorResumeModal('4476926836');
    });
    await new Promise((r) => setTimeout(r, 1500));

    // Verify modal elements
    const filenameLabel = await page.$eval("#trm-filename-label", el => el.textContent.trim());
    const downloadAttr = await page.$eval("#trm-download-btn", el => el.getAttribute("download"));
    const downloadHref = await page.$eval("#trm-download-btn", el => el.getAttribute("href"));

    console.log("Filename label:", filenameLabel);
    console.log("Download attribute:", downloadAttr);
    console.log("Download href:", downloadHref);

    if (!filenameLabel.includes("JoseAdrianRuiz_GeneralMotors_")) {
      throw new Error(`Expected filename to include JoseAdrianRuiz_GeneralMotors_, got: ${filenameLabel}`);
    }

    const screenshotPath = "/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052/verified_tailor_resume_filename.png";
    await page.screenshot({ path: screenshotPath });
    console.log("Screenshot saved to:", screenshotPath);
    console.log("✅ UI Tailored Resume Filename verification successful!");
  } finally {
    await browser.close();
  }
}

verifyUiFilename().catch(err => {
  console.error("Verification failed:", err);
  process.exit(1);
});
