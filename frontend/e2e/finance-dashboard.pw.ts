import { expect, test } from '@playwright/test';

test('finance overview keeps every card visible and fills it from real transactions', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Электронная почта', {exact: true}).fill('overview-qa@example.com');
  await page.getByLabel('Пароль', {exact: true}).fill('Local-QA-Only-9182!');
  await page.getByRole('button', {name: 'Войти', exact: true}).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto('/modules/finance?month=2001-02&currency=EUR');

  const dashboard = page.getByRole('region', {name: 'Сводка финансов'});
  for (const name of ['Разница доходов и расходов', 'Расходы', 'Подписки', 'Куда ушли деньги', 'Ближайшие платежи', 'Прогноз до конца месяца', 'Операции']) {
    await expect(dashboard.getByRole('heading', {name, exact: true})).toBeVisible();
  }
  await expect(dashboard.getByText('Операций пока нет')).toBeVisible();
  await expect(dashboard.locator('.finance-metric')).toHaveText(['—', '—', '—', '—']);
  await page.getByRole('button', {name: 'Следующий месяц'}).click();
  await expect(page).toHaveURL(/month=2001-03&currency=EUR/);
  await page.getByRole('button', {name: 'Предыдущий месяц'}).click();
  await expect(page).toHaveURL(/month=2001-02&currency=EUR/);
  const currency = page.getByRole('group', {name: 'Валюта'});
  await currency.getByRole('button', {name: 'PLN', exact: true}).click();
  await expect(page).toHaveURL(/month=2001-02&currency=PLN/);
  await currency.getByRole('button', {name: 'EUR', exact: true}).click();
  await expect(page).toHaveURL(/month=2001-02&currency=EUR/);
  await page.getByRole('button', {name: 'Импорт выписки'}).click();
  const statement = page.getByRole('dialog', {name: 'Банковская выписка'});
  await expect(statement).toBeVisible();
  await statement.getByRole('button', {name: 'Закрыть окно'}).click();

  await page.keyboard.press('f');
  const editor = page.getByRole('dialog', {name: 'Добавить · операция'});
  await editor.getByLabel('Название', {exact: true}).fill('Покупка для проверки дашборда');
  await editor.getByLabel('Сумма', {exact: true}).fill('125.50');
  await expect(editor.getByLabel('Дата', {exact: true})).toBeHidden();
  const extra = editor.locator('.entry-more > summary');
  await extra.click();
  await editor.getByLabel('Дата', {exact: true}).fill('2001-02-02');
  await editor.getByLabel('Категория', {exact: true}).fill('food');
  await extra.click();
  await editor.getByRole('button', {name: 'Сохранить', exact: true}).click();
  const transaction = dashboard.getByRole('button', {name: /Покупка для проверки дашборда/});
  await expect(transaction).toBeVisible();
  await expect(dashboard.locator('.life-finance-balance .finance-metric')).toHaveText('-125,5 EUR');
  await expect(dashboard.getByRole('img', {name: 'Расходы нарастающим итогом'})).toBeVisible();
  const operations = dashboard.locator('.finance-operations');
  await operations.getByRole('button', {name: 'Доходы', exact: true}).click();
  await expect(operations.getByText('Ничего не найдено')).toBeVisible();
  await operations.getByRole('button', {name: 'Сбросить фильтры'}).click();
  await operations.getByRole('searchbox').fill('>100');
  await operations.getByRole('searchbox').press('Enter');
  await expect(transaction).toBeVisible();
  await operations.getByRole('searchbox').fill('>150');
  await operations.getByRole('searchbox').press('Enter');
  await expect(operations.getByText('Ничего не найдено')).toBeVisible();
  await operations.getByRole('button', {name: 'Сбросить фильтры'}).click();

  await page.setViewportSize({width: 375, height: 850});
  await page.reload();
  await expect(transaction).toBeVisible();
  expect(await page.locator('.app-main').evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await transaction.click();
  const detail = page.getByRole('dialog', {name: 'Покупка для проверки дашборда'});
  await expect(detail).toBeVisible();
  await detail.getByRole('button', {name: 'Удалить', exact: true}).click();
  await page.getByRole('dialog', {name: 'Удалить запись?'}).getByRole('button', {name: 'Удалить', exact: true}).click();
  await expect(operations.getByText('Операций пока нет')).toBeVisible();
  await expect(dashboard.locator('.finance-metric')).toHaveText(['—', '—', '—', '—']);
});
