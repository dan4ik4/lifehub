import {expect, test} from '@playwright/test';

test.beforeEach(async({page})=>{
  await page.goto('/');
  await page.getByLabel('Электронная почта',{exact:true}).fill('overview-qa@example.com');
  await page.getByLabel('Пароль',{exact:true}).fill('Local-QA-Only-9182!');
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto('/planning/lists');
});

test('the add button works and quantity editing survives a gesture outside the dialog', async({page})=>{
  await page.setViewportSize({width:390,height:850});
  const form=page.locator('.inline-add');
  const input=form.getByRole('textbox',{name:'Новый пункт списка'});
  const add=form.getByRole('button',{name:'Добавить',exact:true});
  await add.click();
  await expect(input).toBeFocused();
  const name='Овсяное молоко для проверки';
  await input.fill(name);
  const extras=page.locator('.entry-list-add > .entry-more');
  await expect(extras.getByLabel('Количество')).toBeHidden();
  await extras.locator('summary').click();
  await extras.getByLabel('Количество').fill('2');
  await extras.getByLabel('Единица').fill('л');
  await extras.locator('summary').click();
  await add.locator('svg').click();
  await expect(page.locator('.list-item-row').filter({hasText:name})).toContainText('2 л');
  await page.getByRole('button',{name,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Редактировать пункт'});
  const amount=dialog.getByLabel('Количество');
  await expect(amount).toBeHidden();
  await dialog.locator('.entry-more > summary').click();
  await amount.fill('2.5');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('целое число');
  await amount.fill('3');
  const bounds=await amount.boundingBox();
  if(!bounds)throw new Error('Quantity input is not visible');
  await page.mouse.move(bounds.x+20,bounds.y+bounds.height/2);
  await page.mouse.down();
  await page.mouse.move(2,2);
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect(amount).toHaveValue('3');
  await dialog.getByLabel('Единица').fill('л');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.list-item-row').filter({hasText:name})).toContainText('3 л');
  await page.reload();
  await expect(page.locator('.list-item-row').filter({hasText:name})).toContainText('3 л');
});

test('right-click pinning and drag order persist and appear on Today', async({page})=>{
  const row=page.locator('.life-context [data-planning-list]');
  const title=(name:string)=>row.filter({has:page.getByRole('button',{name:new RegExp('^'+name)})});
  const header=page.locator('.list-detail-header');
  for(const name of ['Поездка QA','Дела QA']){
    await header.getByRole('button',{name:'Новый список',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Новый список',exact:true});
    await dialog.getByLabel('Название').fill(name);
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(header.getByRole('heading')).toHaveText(name);
  }
  await title('Дела QA').dragTo(title('Поездка QA'),{targetPosition:{x:42,y:4}});
  await expect.poll(async()=>await row.locator('.planning-list-open > span').allTextContents()).toEqual(
    expect.arrayContaining(['Покупки','Поездка QA','Дела QA']));
  await expect.poll(async()=>{
    const names=await row.locator('.planning-list-open > span').allTextContents();
    return names.indexOf('Дела QA')<names.indexOf('Поездка QA');
  }).toBe(true);

  await title('Дела QA').getByRole('button',{name:/^Дела QA/}).click({button:'right'});
  let menu=page.getByRole('group',{name:'Действия списка: Дела QA'});
  await menu.getByRole('button',{name:'Закрепить список'}).click();
  await expect(row.first()).toContainText('Дела QA');
  await page.reload();
  await expect(row.first()).toContainText('Дела QA');
  await page.goto('/home');
  await expect(page.locator('.life-context').getByRole('button',{name:/^Дела QA/})).toBeVisible();
  await page.goto('/planning/lists');
  await expect(header.getByRole('heading')).toHaveText('Покупки');
  await title('Дела QA').getByRole('button',{name:'Действия списка: Дела QA',exact:true}).click();
  menu=page.getByRole('group',{name:'Действия списка: Дела QA'});
  await menu.getByRole('button',{name:'Открепить список'}).click();
  await expect(row.first()).toContainText('Покупки');

  await page.setViewportSize({width:390,height:850});
  const mobile=page.locator('.list-collection [data-planning-list]').filter({hasText:'Дела QA'});
  await mobile.getByRole('button',{name:'Действия списка: Дела QA'}).click();
  await page.getByRole('group',{name:'Действия списка: Дела QA'}).getByRole('button',{name:'Закрепить список'}).click();
  const mobileRows=page.locator('.list-collection [data-planning-list]');
  await expect(mobileRows.first()).toContainText('Дела QA');

  const grip=await mobile.locator('.planning-list-grip').boundingBox();
  const target=await mobileRows.filter({hasText:'Покупки'}).boundingBox();
  if(!grip||!target)throw new Error('Rows for touch reordering are not visible');
  const touch=await page.context().newCDPSession(page);
  const coordinates=(x:number,y:number)=>[{x,y}];
  await touch.send('Input.dispatchTouchEvent',{
    type:'touchStart',touchPoints:coordinates(grip.x+grip.width/2,grip.y+grip.height/2),
  });
  await touch.send('Input.dispatchTouchEvent',{
    type:'touchMove',touchPoints:coordinates(target.x+45,target.y+target.height-5),
  });
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(mobileRows.first()).toContainText('Покупки');
});
