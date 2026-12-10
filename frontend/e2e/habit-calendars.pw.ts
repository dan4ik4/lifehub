import { expect, test } from '@playwright/test';

test.use({timezoneId: 'America/Los_Angeles'});

test('both calendars show on scheduled and unscheduled Pro habits at every viewport', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Электронная почта', {exact: true}).fill('overview-qa@example.com');
  await page.getByLabel('Пароль', {exact: true}).fill('Local-QA-Only-9182!');
  await page.getByRole('button', {name: 'Войти', exact: true}).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto('/modules/goals_habits/habits');

  const date = page.getByLabel('Дата привычек');
  const today = await date.inputValue();
  const selected = new Date(today + 'T12:00:00Z');
  const keepWeekday = (selected.getUTCDay() + 5) % 7;
  const monthLength = new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth() + 1, 0)).getUTCDate();
  const title = 'Привычка с отдельным расписанием';
  await page.locator('.gh-toolbar').getByRole('button', {name: 'Добавить', exact: true}).click();
  await page.getByRole('dialog', {name: 'Что добавим?'}).getByRole('button', {name: /Привычку/}).click();
  const editor = page.getByRole('dialog', {name: 'Новая привычка'});
  await editor.getByLabel('Что будете делать?').fill(title);
  const weekdayButtons = editor.getByRole('group', {name: 'Когда повторять'}).getByRole('button');
  await expect(weekdayButtons.first()).toBeHidden();
  await editor.locator('.entry-more > summary').click();
  for (let index = 0; index < 7; index++) {
    if (index !== keepWeekday) await weekdayButtons.nth(index).click();
  }
  await editor.getByRole('button', {name: 'Сохранить', exact: true}).click();
  await expect(editor).toHaveCount(0);

  const habitCard = page.locator('.gh-habit').filter({has: page.getByRole('heading', {name: title, exact: true})});
  const dailyCard = page.locator('.gh-habit').filter({has: page.getByRole('heading', {name: 'Утренняя прогулка', exact: true})});
  await expect(habitCard).toBeVisible();
  await expect(habitCard.getByText('На этот день нет плана.')).toBeVisible();
  await expect(habitCard.getByRole('button', {name: /Отметить:/})).toHaveCount(0);
  await dailyCard.getByRole('button', {name: 'Отметить: Утренняя прогулка'}).click();
  await expect(dailyCard.locator('.gh-week .yes')).toHaveCount(1);
  await expect(dailyCard.locator('.life-habit-month [data-state="done"]')).toHaveCount(1);
  if (selected.getUTCDate() > 1) {
    await page.getByRole('button', {name: 'Предыдущий день'}).click();
    await expect(page.locator('.gh-habits')).toHaveAttribute('aria-busy', 'false');
    await expect(dailyCard.locator('.gh-week .yes')).toHaveCount(0);
    await expect(dailyCard.locator('.life-habit-month [data-state="done"]')).toHaveCount(1);
    await page.getByRole('button', {name: 'Следующий день'}).click();
  }

  for (const width of [1440, 1024, 768, 760, 375, 320]) {
    await page.setViewportSize({width, height: 850});
    for (const card of [habitCard, dailyCard]) {
      const week = card.getByRole('group', {name: 'Последние семь дней'});
      const month = card.getByRole('group', {name: 'Отметки за месяц'});
      await expect(week, `week at ${width}px`).toBeVisible();
      await expect(month, `month at ${width}px`).toBeVisible();
      await expect(week.locator('i')).toHaveCount(7);
      await expect(month.locator('i')).toHaveCount(monthLength);
      expect(await card.evaluate(node => node.scrollWidth - node.clientWidth), `card at ${width}px`).toBeLessThanOrEqual(1);
    }
    expect(await page.locator('.app-main').evaluate(node => node.scrollWidth - node.clientWidth), `page at ${width}px`).toBeLessThanOrEqual(1);
  }

  await page.reload();
  await expect(dailyCard.getByRole('button', {name: 'Отменить отметку: Утренняя прогулка'})).toHaveAttribute('aria-pressed', 'true');
  await expect(habitCard.getByRole('group', {name: 'Последние семь дней'})).toBeVisible();
  await expect(habitCard.getByRole('group', {name: 'Отметки за месяц'})).toBeVisible();
  await page.goto('/modules/goals_habits');
  await expect(dailyCard.getByRole('group', {name: 'Последние семь дней'})).toBeVisible();
  await expect(dailyCard.getByRole('group', {name: 'Отметки за месяц'})).toBeVisible();
  await dailyCard.getByRole('button', {name: 'Отменить отметку: Утренняя прогулка'}).click();
  await expect(dailyCard.getByRole('button', {name: 'Отметить: Утренняя прогулка'})).toHaveAttribute('aria-pressed', 'false');
});
