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

import {Card, CardPreview} from '../src/Card';
import {Content, Text} from '../src/Content';
import {render} from '@react-spectrum/test-utils-internal';

describe('CardPreview', () => {
  it('applies UNSAFE_className and UNSAFE_style in a quiet card', () => {
    let {getByTestId} = render(
      <Card variant="quiet">
        <CardPreview
          data-testid="preview"
          UNSAFE_className="probe"
          UNSAFE_style={{outline: '3px solid magenta'}}>
          Preview
        </CardPreview>
        <Content>
          <Text slot="title">Title</Text>
        </Content>
      </Card>
    );
    let preview = getByTestId('preview');
    expect(preview).toHaveClass('probe');
    expect(preview).toHaveStyle({outline: '3px solid magenta'});
  });
});
