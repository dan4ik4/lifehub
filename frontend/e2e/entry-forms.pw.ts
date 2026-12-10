import { expect, test } from '@playwright/test';

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Электронная почта', {exact: true}).fill('overview-qa@example.com');
  await page.getByLabel('Пароль', {exact: true}).fill('Local-QA-Only-9182!');
  await page.getByRole('button', {name: 'Войти', exact: true}).click();
  await expect(page).toHaveURL(/\/home$/);
});

test('task details stay collapsed and reopen when a hidden date needs attention', async ({page}) => {
  await page.setViewportSize({width: 375, height: 850});
  await page.goto('/planning');
  await page.locator('.tasks-panel').getByRole('button', {name: 'Новая задача'}).click();
  const task = page.getByRole('dialog', {name: 'Новая задача'});
  const more = task.locator('details.entry-more');
  const date = task.getByLabel('Дата', {exact: true});
  const note = task.getByLabel('Заметка', {exact: true});
  await expect(task).toHaveClass(/theme-plans/);
  await expect(task.getByLabel('Название', {exact: true})).toBeFocused();
  await expect(date).toBeHidden();
  await expect(note).toBeHidden();
  await task.getByLabel('Название', {exact: true}).fill('Проверка короткой формы задачи');
  await more.locator('summary').click();
  await note.fill('Сохранить заметку вместе с задачей');
  await date.fill('');
  await more.locator('summary').click();
  await task.getByRole('button', {name: 'Создать задачу'}).click();
  await expect(date).toBeVisible();
  await task.getByRole('switch', {name: 'Добавить дедлайн'}).uncheck();
  await more.locator('summary').click();
  await expect(note).toBeHidden();
  const saved = page.waitForResponse(r => r.url().endsWith('/api/v1/planning/tasks') && r.request().method() === 'POST');
  await task.getByRole('button', {name: 'Создать задачу'}).click();
  expect((await saved).ok()).toBe(true);
  expect((await saved).request().postDataJSON()).toMatchObject({due_at: null, notes: 'Сохранить заметку вместе с задачей'});
  await expect(task).toBeHidden();
});

test('diary and goal creation start with their main field and keep optional values on save', async ({page}) => {
  await page.goto('/modules/books/diary');
  const diary = page.locator('.life-diary-compose');
  await expect(diary).toHaveClass(/theme-books/);
  await expect(diary.getByLabel('Название', {exact: true})).toBeHidden();
  await expect(diary.getByRole('group', {name: 'Как прошёл день?'})).toBeHidden();
  await diary.getByLabel('Запись в дневник', {exact: true}).fill('Текст записи из короткой формы');
  await diary.locator('.entry-more > summary').click();
  await diary.getByLabel('Название', {exact: true}).fill('Проверка меток дневника');
  await diary.getByRole('button', {name: '4', exact: true}).click();
  await diary.getByLabel('Теги через запятую').fill('день, проверка');
  await diary.locator('.entry-more > summary').click();
  const saved = page.waitForResponse(r => r.url().endsWith('/api/v1/diary/entries') && r.request().method() === 'POST');
  await diary.getByRole('button', {name: 'Сохранить', exact: true}).click();
  expect((await saved).ok()).toBe(true);
  const entry = await (await saved).json();
  expect(entry).toMatchObject({title: 'Проверка меток дневника', mood: 4, tags: ['день', 'проверка']});
  await page.reload();
  await expect(page.getByText('Проверка меток дневника', {exact: true}).first()).toBeVisible();

  await page.setViewportSize({width: 375, height: 850});
  await page.goto('/modules/goals_habits/goals');
  await page.getByRole('button', {name: 'Своя цель', exact: true}).click();
  const goal = page.getByRole('dialog', {name: 'Новая цель'});
  await expect(goal.getByLabel('Чего хотите достичь?')).toBeVisible();
  await expect(goal.getByLabel('Срок', {exact: true})).toBeHidden();
  await goal.getByLabel('Чего хотите достичь?').fill('Цель с одним полем');
  await goal.getByRole('button', {name: 'Сохранить', exact: true}).click();
  await expect(goal).toBeHidden();
  await expect(page.getByRole('heading', {name: 'Цель с одним полем'})).toBeVisible();
});

test('expanded module forms fit a narrow phone', async ({page}) => {
  await page.setViewportSize({width: 320, height: 720});
  for (const [path, action, theme] of [
    ['/modules/health/programs', 'Новая программа', 'theme-health'],
    ['/modules/health/nutrition', 'Добавить еду: Обед', 'theme-health'],
    ['/modules/health/medications', 'Добавить лекарство', 'theme-health'],
    ['/modules/finance', 'Операция', 'theme-finance'],
    ['/modules/books', 'Добавить книгу', 'theme-books'],
  ]) {
    await page.goto(path);
    await page.getByRole('button', {name: action, exact: true}).first().click();
    const form = page.getByRole('dialog');
    await expect(form).toHaveClass(new RegExp(theme));
    await form.locator('.entry-more > summary').first().click();
    const overflow = await form.evaluate(node => node.scrollWidth - node.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
    await form.getByRole('button', {name: 'Закрыть окно'}).click();
    await expect(form).toBeHidden();
  }
});

test('a linked habit can be recorded from the goal card and updates its target', async ({page}) => {
  await page.goto('/modules/goals_habits/goals');
  await page.getByRole('button', {name: 'Своя цель', exact: true}).click();
  const goal = page.getByRole('dialog', {name: 'Новая цель'});
  await goal.getByLabel('Чего хотите достичь?').fill('Отложить 1000 злотых');
  await goal.locator('.entry-more > summary').click();
  await goal.getByLabel('Как измерять результат').selectOption('number');
  await goal.getByLabel('Хочу достичь').fill('1000');
  await goal.getByLabel('Единица', {exact: true}).fill('zł');
  await goal.getByRole('button', {name: 'Сохранить', exact: true}).click();
  const card = page.locator('.gh-goal').filter({has: page.getByRole('heading', {name: 'Отложить 1000 злотых'})});
  await card.getByRole('button', {name: /Привычка для этой цели/}).click();
  const habit = page.getByRole('dialog', {name: 'Новая привычка'});
  await habit.getByLabel('Что будете делать?').fill('Отложить 100 злотых');
  await expect(habit.getByLabel('Единица', {exact: true})).toHaveValue('zł');
  await habit.getByLabel('План на день').fill('100');
  await habit.getByRole('button', {name: 'Сохранить', exact: true}).click();
  await card.getByRole('button', {name: /Отметить за/}).click();
  const entry = page.getByRole('dialog', {name: 'Отложить 100 злотых'});
  await expect(entry.getByLabel(/Всего за день/)).toHaveValue('100');
  await entry.getByRole('button', {name: 'Сохранить', exact: true}).click();
  await expect(card).toContainText('10%');
  await page.reload();
  await expect(card).toContainText('10%');
});
