# Codemod for @react-aria/test-utils 1.0 GA API update

Updates test files that use `@react-aria/test-utils` or `@react-spectrum/test-utils` when upgrading from RC to 1.0 GA, migrating the split `Dialog` tester into separate `Modal` and `Popover` testers.

```diff
- import {User, type DialogTester} from '@react-aria/test-utils';
+ import {User, type ModalTester} from '@react-aria/test-utils';

- let dialogTester = testUtilUser.createTester('Dialog', {root: button, overlayType: 'modal'});
+ let dialogTester = testUtilUser.createTester('Modal', {root: button});
  await dialogTester.open();
- let dialog = dialogTester.getDialog();
+ let dialog = dialogTester.getModal();

- let popoverTester = testUtilUser.createTester('Dialog', {root: button, overlayType: 'popover'});
+ let popoverTester = testUtilUser.createTester('Popover', {root: button});
  await popoverTester.open();
- let popover = popoverTester.getDialog();
+ let popover = popoverTester.getPopover();
```

Notes:
- Calls with a dynamic `overlayType` (e.g. `{root, overlayType: type}`) or object spread (`{...opts}`) are left untouched for manual review.
- If you are upgrading from beta (before RC), run `test-utils-rc-update` first and then `test-utils-ga-update`.

## Usage

Run `npx @react-spectrum/codemods test-utils-ga-update` from the directory you want to update test files in.

### Options

- `--ignore-pattern` - A [glob pattern](https://github.com/facebook/jscodeshift?tab=readme-ov-file#ignoring-files-and-directories) of files to ignore. Defaults to `**/node_modules/**`.
- `--dry` - Run the codemod without making changes to the files.
- `--path` - The path to the directory to run the codemod in. Defaults to the current directory.
