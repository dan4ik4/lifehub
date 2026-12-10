import {expect, test} from '@playwright/test';

test('calendar time and event text stay readable on phone and desktop', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Электронная почта', {exact:true}).fill('overview-qa@example.com');
  await page.getByLabel('Пароль', {exact:true}).fill('Local-QA-Only-9182!');
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await expect(page).toHaveURL(/\/home$/);

  for(const width of [1440,390,320]) {
    await page.setViewportSize({width,height:850});
    await page.goto('/planning/calendar');
    const toolbar=page.getByRole('group',{name:'Вид календаря'});
    await toolbar.getByRole('button',{name:'День',exact:true}).click();
    const hour=page.locator('.hour-axis span').filter({hasText:'09:00'});
    await expect(hour).toHaveCSS('font-size','14px');
    const events=page.locator('.calendar-block');
    await expect(events.first()).toBeVisible();
    await expect(events.first().locator('time')).toHaveCSS('font-size','14px');
    await expect(events.first().locator('time')).toHaveCSS('opacity','1');
    const ratios=await events.evaluateAll(nodes=>nodes.map(node=>{
      const luminance=(value:string)=>{
        const colors=(value.match(/[\d.]+/g)??[]).slice(0,3).map(Number);
        const linear=colors.map(channel=>channel/255).map(channel=>channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4);
        return linear[0]*.2126+linear[1]*.7152+linear[2]*.0722;
      };
      const fg=luminance(getComputedStyle(node.querySelector('time')!).color);
      const bg=luminance(getComputedStyle(node).backgroundColor);
      return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
    }));
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
    await expect(page.locator('.calendar-panel')).toBeVisible();
    expect(await page.locator('.app-main').evaluate(main=>main.scrollWidth-main.clientWidth)).toBeLessThanOrEqual(1);

    await toolbar.getByRole('button',{name:'Неделя',exact:true}).click();
    const week=page.locator('.calendar-overflow.week');
    await expect(week).toBeVisible();
    if(width<800)expect(await week.evaluate(node=>node.scrollWidth>node.clientWidth)).toBe(true);
    await toolbar.getByRole('button',{name:'Месяц',exact:true}).click();
    await expect(page.locator('.hub-month-weekday').first()).toHaveCSS('font-size','14px');
  }

  await page.setViewportSize({width:375,height:850});
  for(const path of ['/modules/finance','/modules/finance/transactions','/modules/books']) {
    await page.goto(path,{waitUntil:'networkidle'});
    const main=page.locator('.app-main');
    await expect(main).toBeVisible();
    const overflow=await main.evaluate(box=>box.scrollWidth-box.clientWidth);
    expect(overflow,path).toBeLessThanOrEqual(1);
  }
});
