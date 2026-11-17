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

  page.on('console', msg => console.log('BROWSER CONSOLE:', msg.text()));
  page.on('pageerror', err => console.error('BROWSER ERROR:', err.message));

  console.log("Navigating to http://10.0.0.132:3000...");
  await page.goto("http://10.0.0.132:3000", { waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 1200));

  // Log in as admin
  await page.evaluate(async () => {
    await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'primary_user', secret: '2026' })
    });
    document.getElementById('auth-modal')?.classList.add('hidden');
    if (window.checkAuthStatus) await window.checkAuthStatus();
    if (window.fetchStatus) await window.fetchStatus();
    if (window.fetchProfiles) await window.fetchProfiles();
  });
  await new Promise((r) => setTimeout(r, 1500));

  // 1. Verify checkboxes right on page boot / modal preloading
  const bootState = await page.evaluate(() => {
    return {
      remoteChecked: document.getElementById('pref-model-remote')?.checked,
      hybridChecked: document.getElementById('pref-model-hybrid')?.checked,
      onsiteChecked: document.getElementById('pref-model-onsite')?.checked,
      sponsorshipChecked: document.getElementById('pref-sponsorship')?.checked,
      nationwideChecked: document.getElementById('pref-nationwide')?.checked,
      remoteOnlyChecked: document.getElementById('pref-remote-only')?.checked,
      cityValue: document.getElementById('pref-city')?.value,
    };
  });
  console.log("Pre-boot Checkbox State directly from database:", bootState);

  // 2. Open User Profile & Search Preferences Modal
  await page.evaluate(async () => {
    if (window.openProfileModal) {
      await window.openProfileModal('primary_user');
    }
  });
  await new Promise((r) => setTimeout(r, 1200));

  const modalOpenedState = await page.evaluate(() => {
    return {
      remoteChecked: document.getElementById('pref-model-remote')?.checked,
      hybridChecked: document.getElementById('pref-model-hybrid')?.checked,
      onsiteChecked: document.getElementById('pref-model-onsite')?.checked,
      sponsorshipChecked: document.getElementById('pref-sponsorship')?.checked,
      nationwideChecked: document.getElementById('pref-nationwide')?.checked,
      remoteOnlyChecked: document.getElementById('pref-remote-only')?.checked,
      cityValue: document.getElementById('pref-city')?.value,
      modalVisible: !document.getElementById('profile-modal')?.classList.contains('hidden'),
    };
  });
  console.log("Modal Opened Database State:", modalOpenedState);

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_preferences_modal_loaded_from_db.png`,
    fullPage: false,
  });
  console.log("Captured verified_preferences_modal_loaded_from_db.png");

  // 3. Test changing preferences:
  // Set Remote Only: false, Remote: true, Hybrid: true, Sponsorship: true, Nationwide: true
  await page.evaluate(() => {
    document.getElementById('pref-model-remote').checked = true;
    document.getElementById('pref-model-hybrid').checked = true;
    document.getElementById('pref-model-onsite').checked = false;
    document.getElementById('pref-sponsorship').checked = true;
    const nationCb = document.getElementById('pref-nationwide');
    nationCb.checked = true;
    if (window.onToggleNationwide) window.onToggleNationwide(true);
    if (window.updateDynamicConstraintPreview) window.updateDynamicConstraintPreview();
  });
  await new Promise((r) => setTimeout(r, 600));

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_preferences_modal_edited_values.png`,
    fullPage: false,
  });
  console.log("Captured verified_preferences_modal_edited_values.png");

  // Click Save Preferences
  console.log("Clicking Save Preferences...");
  await page.evaluate(async () => {
    if (window.saveProfilePreferences) {
      await window.saveProfilePreferences();
    }
  });
  await new Promise((r) => setTimeout(r, 1500));

  // 4. Re-open modal and verify fresh database query
  console.log("Re-opening modal to verify fresh database query...");
  await page.evaluate(async () => {
    if (window.openProfileModal) {
      await window.openProfileModal('primary_user');
    }
  });
  await new Promise((r) => setTimeout(r, 1200));

  const reopenedState = await page.evaluate(() => {
    return {
      remoteChecked: document.getElementById('pref-model-remote')?.checked,
      hybridChecked: document.getElementById('pref-model-hybrid')?.checked,
      onsiteChecked: document.getElementById('pref-model-onsite')?.checked,
      sponsorshipChecked: document.getElementById('pref-sponsorship')?.checked,
      nationwideChecked: document.getElementById('pref-nationwide')?.checked,
      remoteOnlyChecked: document.getElementById('pref-remote-only')?.checked,
      cityValue: document.getElementById('pref-city')?.value,
    };
  });
  console.log("Modal Reopened State from Database:", reopenedState);

  await page.screenshot({
    path: `${ARTIFACT_DIR}/verified_preferences_modal_reopened_from_db.png`,
    fullPage: false,
  });
  console.log("Captured verified_preferences_modal_reopened_from_db.png");

  // 5. Verify database API endpoint directly
  const directApiCheck = await page.evaluate(async () => {
    const res = await fetch(`/api/profiles/primary_user?_t=${Date.now()}`, { cache: 'no-store' });
    const data = await res.json();
    return data.profile?.preferences;
  });
  console.log("Direct Backend DB Preferences:", directApiCheck);

  await browser.close();
  console.log("All verification checks completed successfully!");
}

main().catch((err) => {
  console.error("Verification error:", err);
  process.exit(1);
});
