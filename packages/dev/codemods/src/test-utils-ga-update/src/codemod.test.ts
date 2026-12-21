// @ts-ignore
import {defineInlineTest} from 'jscodeshift/dist/testUtils';
import transform from './codemod';

function test(name: string, input: string, output: string) {
  defineInlineTest(transform, {}, input, output, name);
}

test(
  'modal: rewrites explicit overlayType modal and getDialog()',
  `
const dialogTester = testUtilUser.createTester('Dialog', {root: button, overlayType: 'modal'});
await dialogTester.open();
let dialog = dialogTester.getDialog();
await dialogTester.close();
`,
  `
const dialogTester = testUtilUser.createTester('Modal', {
  root: button
});
await dialogTester.open();
let dialog = dialogTester.getModal();
await dialogTester.close();
`
);

test(
  'modal: defaults omitted overlayType to Modal and rewrites getDialog()',
  `
const dialogTester = testUtilUser.createTester('Dialog', {root: button, interactionType: 'mouse'});
await dialogTester.open();
expect(dialogTester.getDialog()).toBeVisible();
`,
  `
const dialogTester = testUtilUser.createTester('Modal', {root: button, interactionType: 'mouse'});
await dialogTester.open();
expect(dialogTester.getModal()).toBeVisible();
`
);

test(
  'popover: rewrites overlayType popover and getDialog()',
  `
const dialogTester = testUtilUser.createTester('Dialog', {root: button, overlayType: 'popover'});
await dialogTester.open();
let popover = dialogTester.getDialog();
await dialogTester.close();
`,
  `
const dialogTester = testUtilUser.createTester('Popover', {
  root: button
});
await dialogTester.open();
let popover = dialogTester.getPopover();
await dialogTester.close();
`
);

test(
  'separate scopes: handles reusing the same variable name for Modal and Popover tests in one file',
  `
it('modal test', async () => {
  let dialogTester = testUtilUser.createTester('Dialog', {root: button, overlayType: 'modal'});
  await dialogTester.open();
  expect(dialogTester.getDialog()).toBeVisible();
});

it('popover test', async () => {
  let dialogTester = testUtilUser.createTester('Dialog', {root: button, overlayType: 'popover'});
  await dialogTester.open();
  expect(dialogTester.getDialog()).toBeVisible();
});
`,
  `
it('modal test', async () => {
  let dialogTester = testUtilUser.createTester('Modal', {
    root: button
  });
  await dialogTester.open();
  expect(dialogTester.getModal()).toBeVisible();
});

it('popover test', async () => {
  let dialogTester = testUtilUser.createTester('Popover', {
    root: button
  });
  await dialogTester.open();
  expect(dialogTester.getPopover()).toBeVisible();
});
`
);

test(
  'reassignment: tracks Modal then Popover reassignment within the same scope',
  `
let dialogTester = testUtilUser.createTester('Dialog', {root: button1, overlayType: 'modal'});
expect(dialogTester.getDialog()).toBeVisible();
dialogTester = testUtilUser.createTester('Dialog', {root: button2, overlayType: 'popover'});
expect(dialogTester.getDialog()).toBeVisible();
`,
  `
let dialogTester = testUtilUser.createTester('Modal', {
  root: button1
});
expect(dialogTester.getModal()).toBeVisible();
dialogTester = testUtilUser.createTester('Popover', {
  root: button2
});
expect(dialogTester.getPopover()).toBeVisible();
`
);

test(
  'optional chaining and direct chaining on createTester',
  `
let modal = testUtilUser.createTester('Dialog', {root: button, overlayType: 'modal'}).getDialog();
let popover = testUtilUser.createTester('Dialog', {root: button, overlayType: 'popover'}).getDialog();
let tester = testUtilUser?.createTester('Dialog', {root: button, overlayType: 'popover'});
tester?.getDialog();
`,
  `
let modal = testUtilUser.createTester('Modal', {
  root: button
}).getModal();
let popover = testUtilUser.createTester('Popover', {
  root: button
}).getPopover();
let tester = testUtilUser?.createTester('Popover', {
  root: button
});
tester?.getPopover();
`
);

test(
  'type imports: updates DialogTester import and annotation for Modal-only file',
  `
import {User, type DialogTester} from '@react-aria/test-utils';

let tester: DialogTester = user.createTester('Dialog', {root: button, overlayType: 'modal'});
tester.getDialog();
`,
  `
import {User, type ModalTester} from '@react-aria/test-utils';

let tester: ModalTester = user.createTester('Modal', {
  root: button
});
tester.getModal();
`
);

test(
  'type imports: updates DialogTester import and annotations in mixed Modal and Popover file',
  `
import type {DialogTester} from '@react-spectrum/test-utils';

let modalTester: DialogTester = user.createTester('Dialog', {root: button1, overlayType: 'modal'});
modalTester.getDialog();
let popoverTester: DialogTester = user.createTester('Dialog', {root: button2, overlayType: 'popover'});
popoverTester.getDialog();
`,
  `
import type {ModalTester, PopoverTester} from '@react-spectrum/test-utils';

let modalTester: ModalTester = user.createTester('Modal', {
  root: button1
});
modalTester.getModal();
let popoverTester: PopoverTester = user.createTester('Popover', {
  root: button2
});
popoverTester.getPopover();
`
);

test(
  'dynamic overlayType and spread opts: leaves ambiguous calls untouched',
  `
let t1 = user.createTester('Dialog', {root: button, overlayType: type});
t1.getDialog();
let t2 = user.createTester('Dialog', {root: button, ...extraOpts});
t2.getDialog();
let t3 = user.createTester('Dialog', opts);
t3.getDialog();
`,
  `
let t1 = user.createTester('Dialog', {root: button, overlayType: type});
t1.getDialog();
let t2 = user.createTester('Dialog', {root: button, ...extraOpts});
t2.getDialog();
let t3 = user.createTester('Dialog', opts);
t3.getDialog();
`
);

test(
  'does not modify unrelated patterns or non-tester getDialog() calls',
  `
const menuTester = user.createTester('Menu', {root: button});
const otherObj = getOtherDialogHelper();
otherObj.getDialog();
`,
  `
const menuTester = user.createTester('Menu', {root: button});
const otherObj = getOtherDialogHelper();
otherObj.getDialog();
`
);
