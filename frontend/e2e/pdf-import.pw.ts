import {expect, test} from '@playwright/test';

test('a PDF finishes in the background without any row selection', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByLabel('Электронная почта', {exact:true}).fill('overview-qa@example.com');
  await page.getByLabel('Пароль', {exact:true}).fill('Local-QA-Only-9182!');
  await page.getByRole('button', {name:'Войти',exact:true}).click();
  await expect(page).toHaveURL(/\/home$/);

  const pending = {id:'11111111-1111-4111-8111-111111111111', account:'Банковская выписка',
    source_format:'pdf', status:'processing', expired:false, result:null, rows:[]};
  const ready = {...pending,status:'applied',result:{added:120,skipped_duplicates:2,skipped_unrecognized:1,
    totals_minor:{PLN:{income:'500',expense:'147600'}},latest:{day:'2026-11-05',currency:'PLN'}}};
  let current:typeof pending|typeof ready|null = null;
  await page.route('**/api/v1/finance/pdf-imports', async route=>{
    expect(route.request().postDataJSON()).toMatchObject({account:'',currency:'PLN',consent:true,auto_apply:true});
    current=pending;
    await route.fulfill({json:pending});
  });
  await page.route('**/api/v1/finance/csv-imports?summary=true', route=>route.fulfill({json:{items:current?[current]:[]}}));
  await page.route(`**/api/v1/finance/csv-imports/${pending.id}?summary=true`, route=>route.fulfill({json:current}));
  await page.route('**/api/v1/finance/csv-imports/*/confirm', ()=>{throw new Error('Automatic import must not confirm rows');});

  await page.goto('/modules/finance/transactions');
  const open=page.getByRole('button',{name:'Импорт выписки'});
  await open.click();
  const dialog=page.getByRole('dialog',{name:'Банковская выписка'});
  await dialog.getByLabel('Файл выписки').setInputFiles({name:'monthly.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7')});
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByRole('button',{name:'Импортировать операции'}).click();
  await expect(dialog.getByRole('status')).toContainText('Выписка обрабатывается.');
  await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await expect(dialog).toBeHidden();

  await open.click();
  await dialog.getByText('Последние импорты',{exact:true}).click();
  await dialog.getByRole('button',{name:/PDF.*Разбирается/}).click();
  current=ready;
  await expect(dialog.getByRole('status')).toHaveText('Сохранено операций: 120');
  await expect(dialog.getByText('Уже были в финансах: 2')).toBeVisible();
  await expect(dialog.getByText('Не удалось сверить с выпиской: 1')).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByRole('button',{name:'Открыть операции'}).click();
  await expect(page).toHaveURL(/\/modules\/finance\/transactions\?month=2026-11&currency=PLN$/);
});
