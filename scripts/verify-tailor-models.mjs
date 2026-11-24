import puppeteer from "puppeteer-core";
import assert from "node:assert";

const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ARTIFACT_DIR = "/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052";

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,920"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 920 });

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

    // Inspect trm-model-select options
    const modelOptions = await page.evaluate(() => {
      const select = document.getElementById('trm-model-select');
      if (!select) return [];
      return Array.from(select.options).map(o => ({ value: o.value, text: o.text }));
    });

    console.log("Tailor Resume Model Options:", modelOptions);
    assert(modelOptions.length >= 5, `Expected at least 5 models, got ${modelOptions.length}`);
    const values = modelOptions.map(o => o.value);
    assert(values.includes('gemma4:12b'), "Expected gemma4:12b in tailor models");
    assert(values.includes('gemma4:e4b'), "Expected gemma4:e4b in tailor models");
    assert(values.includes('qwen3.5:9b'), "Expected qwen3.5:9b in tailor models");

    // Open Tailor Modal for any dummy job
    console.log("Testing openTailorResumeModal...");
    await page.evaluate(() => {
      const fakeJob = {
        job_id: 'test-job-model-check',
        title: 'Senior MES Engineer',
        company: 'Siemens',
        location: 'Detroit, MI',
        workplace_type: 'Hybrid',
        evaluation: { score: 8.5 }
      };
      if (!window.state) window.state = {};
      if (!window.state.jobs) window.state.jobs = [];
      window.state.jobs.push(fakeJob);
      if (typeof openTailorResumeModal === 'function') {
        openTailorResumeModal('test-job-model-check');
      }
    });
    await new Promise((r) => setTimeout(r, 1000));

    // Take screenshot of the Tailor Resume Modal showing dynamic AI models
    await page.screenshot({
      path: `${ARTIFACT_DIR}/verified_tailor_ai_model_dynamic_selector.png`,
      fullPage: false
    });
    console.log("Saved verified_tailor_ai_model_dynamic_selector.png");

    console.log("\n✅ Tailor AI Model Engine Selector Verification Passed Successfully!");
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error("Test failed:", err);
  process.exit(1);
});
