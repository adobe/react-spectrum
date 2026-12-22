/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {CodeBlock} from '@react-spectrum/s2-docs/src/CodeBlock';
import {LayeredArchitecture} from './LayeredArchitecture';

export default function LayeredArchitectureServer() {
  return (
    <LayeredArchitecture
      numberFieldCodeBlock={
        <CodeBlock lang="tsx" unstyled>
          {`<NumberField defaultValue={12}>
  <Label>Rotation</Label>
  <Group>
    <Button slot="decrement">−</Button>
    <Input />
    <Button slot="increment">+</Button>
  </Group>
</NumberField>`}
        </CodeBlock>
      }
      scrubLabelCodeBlock={
        <CodeBlock lang="tsx" unstyled>
          {`function ScrubLabel({children}) {
  let state = useContext(NumberFieldStateContext)!;
  let {moveProps} = useMove({
    onMove: e => state.setNumberValue(state.numberValue + e.deltaX)
  });
  return <Label {...moveProps}>{children}</Label>;
}`}
        </CodeBlock>
      }
    />
  );
}
