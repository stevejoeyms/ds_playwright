'use strict';

const {readFileSync}=require('node:fs');
const {createRequire}=require('node:module');
const {chromium}=createRequire(process.argv[2])('playwright');
const login=readFileSync(0,'utf8');

async function main() {
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({locale:'zh-CN'});
    page.setDefaultTimeout(12000);
    await page.goto(login);
    await page.getByRole('button',{name:'继续',exact:true}).click();
    const editor=page.locator('[contenteditable=true]');
    await editor.fill('只在隔离测试页执行合成授权回归。');
    await editor.press('Enter');

    const exact=text=>page.getByText(text,{exact:true});
    const submit=()=>page.getByRole('button',{name:'提交',exact:true}).click();
    await exact('是否允许助手在 first.invalid 上操作？').waitFor();
    for (const option of ['仅允许本次','本对话允许','拒绝']) await exact(option).waitFor();
    await exact('本对话允许').click();
    await submit();

    await exact('是否允许助手在 other.invalid 上操作？').waitFor();
    await exact('拒绝').click();
    await submit();
    await exact('OK').last().waitFor();
  } finally {
    await browser.close();
  }
}

main().catch(error=>{
  console.error(String(error).replaceAll(login,'[local login URL]'));
  process.exitCode=1;
});
