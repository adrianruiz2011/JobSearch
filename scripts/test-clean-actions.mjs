import puppeteer from 'puppeteer-core';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ARTIFACT_DIR = '/Users/adrian/.gemini/antigravity/brain/8baf367c-2a6c-46a7-b3b2-c44247c6b052';

async function testClean() {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,920'],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 920 });

  page.on('dialog', async dialog => {
    console.log('Dialog opened:', dialog.message());
    await dialog.accept();
  });

  await page.goto('http://10.0.0.132:3000', { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 1000));

  // Log in
  await page.evaluate(() => {
    const idInput = document.getElementById('login-identifier');
    const secInput = document.getElementById('login-secret');
    if (idInput && secInput && window.handleLoginSubmit) {
      idInput.value = 'primary_user';
      secInput.value = '2026';
      window.handleLoginSubmit();
    }
  });
  await new Promise(r => setTimeout(r, 2000));

  // Go to Companies page
  await page.evaluate(() => window.switchMenuTab('companies'));
  await new Promise(r => setTimeout(r, 1000));

  // Click Clean Companies button
  console.log('Triggering cleanCompanies()...');
  await page.evaluate(() => window.cleanCompanies());
  await new Promise(r => setTimeout(r, 2000));

  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_after_clean_companies.png` });

  // Go to Dashboard
  await page.evaluate(() => window.switchMenuTab('dashboard'));
  await new Promise(r => setTimeout(r, 1000));
  await page.screenshot({ path: `${ARTIFACT_DIR}/verified_after_clean_dashboard.png` });

  const metrics = await page.evaluate(() => ({
    kpiCompanies: document.getElementById('stat-kpi-companies')?.textContent?.trim(),
    kpiJobs: document.getElementById('stat-kpi-jobs')?.textContent?.trim(),
    kpiApps: document.getElementById('stat-kpi-applications')?.textContent?.trim(),
    kpiMatches: document.getElementById('stat-kpi-matches')?.textContent?.trim(),
    cpCompaniesVal: document.getElementById('cp-companies-val')?.textContent?.trim(),
    cpJobsVal: document.getElementById('cp-jobs-val')?.textContent?.trim(),
    cpAppliedVal: document.getElementById('cp-applied-val')?.textContent?.trim(),
  }));
  console.log('Metrics after Clean Companies:', metrics);

  await browser.close();
}

testClean().catch(console.error);

