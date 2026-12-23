/*
 * Copyright 2022 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {Button} from '../src/Button';

import {Collection} from 'react-aria/Collection';
import {ComboBox, ComboBoxProps, ComboBoxStateContext} from '../src/ComboBox';
import {Dialog, DialogTrigger} from '../src/Dialog';
import {Group} from '../src/Group';
import {Input} from '../src/Input';
import {Key} from '@react-types/shared';
import {Label} from '../src/Label';
import {ListBox} from '../src/ListBox';
import {ListBoxLoadMoreItem} from '../src/ListBox';
import {ListLayout} from 'react-stately/useVirtualizerState';
import {LoadingSpinner, MyListBoxItem} from './utils';
import {Meta, StoryObj} from '@storybook/react';
import {Modal, ModalOverlay} from '../src/Modal';
import {Popover} from '../src/Popover';
import React, {JSX, useMemo, useState} from 'react';
import styles from '../example/index.css';
import {Tag, TagGroup} from 'vanilla-starter/TagGroup';
import {useAsyncList} from 'react-stately/useAsyncList';
import {useFilter} from 'react-aria/useFilter';
import {Virtualizer} from '../src/Virtualizer';
import './styles.css';

export default {
  title: 'React Aria Components/ComboBox',
  component: ComboBox
} as Meta<typeof ComboBox>;

export type ComboBoxStory = StoryObj<typeof ComboBox>;
export type ComboBoxStoryObj = StoryObj<typeof ComboBox>;

export const ComboBoxExample: ComboBoxStory = {
  render: () => (
    <ComboBox name="combo-box-example" data-testid="combo-box-example" allowsEmptyCollection>
      <Label style={{display: 'block'}}>Test</Label>
      <div style={{display: 'flex'}}>
        <Input />
        <Button>
          <span aria-hidden="true" style={{padding: '0 2px'}}>
            ▼
          </span>
        </Button>
      </div>
      <Popover>
        <ListBox
          renderEmptyState={renderEmptyState}
          data-testid="combo-box-list-box"
          className={styles.menu}
          style={{width: 'var(--trigger-width)'}}>
          <MyListBoxItem>Foo</MyListBoxItem>
          <MyListBoxItem>Bar</MyListBoxItem>
          <MyListBoxItem>Baz</MyListBoxItem>
          <MyListBoxItem href="http://google.com">Google</MyListBoxItem>
          <MyListBoxLoaderIndicator />
        </ListBox>
      </Popover>
    </ComboBox>
  )
};

interface ComboBoxItem {
  id: string;
  name: string;
}

let items: ComboBoxItem[] = [
  {id: '1', name: 'Foo'},
  {id: '2', name: 'Bar'},
  {id: '3', name: 'Baz'}
];
export const ComboBoxRenderPropsStatic: ComboBoxStory = {
  render: () => (
    <ComboBox data-testid="combo-box-render-props-static">
      {({isOpen}) => (
        <>
          <Label style={{display: 'block'}}>Test</Label>
          <div style={{display: 'flex'}}>
            <Input />
            <Button>
              <span aria-hidden="true" style={{padding: '0 2px'}}>
                {isOpen ? '▲' : '▼'}
              </span>
            </Button>
          </div>
          <Popover placement="bottom end">
            <ListBox className={styles.menu}>
              <MyListBoxItem>Foo</MyListBoxItem>
              <MyListBoxItem>Bar</MyListBoxItem>
              <MyListBoxItem>Baz</MyListBoxItem>
            </ListBox>
          </Popover>
        </>
      )}
    </ComboBox>
  )
};

export const ComboBoxRenderPropsDefaultItems: ComboBoxStory = {
  render: () => (
    <ComboBox defaultItems={items}>
      {({isOpen}) => (
        <>
          <Label style={{display: 'block'}}>Test</Label>
          <div style={{display: 'flex'}}>
            <Input />
            <Button>
              <span aria-hidden="true" style={{padding: '0 2px'}}>
                {isOpen ? '▲' : '▼'}
              </span>
            </Button>
          </div>
          <Popover placement="bottom end">
            <ListBox className={styles.menu}>
              {(item: ComboBoxItem) => <MyListBoxItem id={item.id}>{item.name}</MyListBoxItem>}
            </ListBox>
          </Popover>
        </>
      )}
    </ComboBox>
  )
};

export const ComboBoxRenderPropsItems: ComboBoxStoryObj = {
  render: () => (
    <ComboBox items={items}>
      {({isOpen}) => (
        <>
          <Label style={{display: 'block'}}>Test</Label>
          <div style={{display: 'flex'}}>
            <Input />
            <Button>
              <span aria-hidden="true" style={{padding: '0 2px'}}>
                {isOpen ? '▲' : '▼'}
              </span>
            </Button>
          </div>
          <Popover placement="bottom end">
            <ListBox className={styles.menu}>
              {(item: ComboBoxItem) => <MyListBoxItem id={item.id}>{item.name}</MyListBoxItem>}
            </ListBox>
          </Popover>
        </>
      )}
    </ComboBox>
  ),
  parameters: {
    description: {
      data: "Note this won't filter the items in the listbox because it is fully controlled"
    }
  }
};

export const ComboBoxRenderPropsListBoxDynamic: ComboBoxStory = {
  render: () => (
    <ComboBox>
      {({isOpen}) => (
        <>
          <Label style={{display: 'block'}}>Test</Label>
          <div style={{display: 'flex'}}>
            <Input />
            <Button>
              <span aria-hidden="true" style={{padding: '0 2px'}}>
                {isOpen ? '▲' : '▼'}
              </span>
            </Button>
          </div>
          <Popover placement="bottom end">
            <ListBox className={styles.menu} items={items}>
              {item => <MyListBoxItem id={item.id}>{item.name}</MyListBoxItem>}
            </ListBox>
          </Popover>
        </>
      )}
    </ComboBox>
  )
};

export const ComboBoxAsyncLoadingExample: ComboBoxStory = {
  render: function ComboBoxAsyncLoadingExample() {
    let list = useAsyncList<ComboBoxItem>({
      async load({filterText}) {
        let json = (await new Promise(resolve => {
          setTimeout(() => {
            resolve(
              filterText
                ? items.filter(item => {
                    let name = item.name.toLowerCase();
                    for (let filterChar of filterText.toLowerCase()) {
                      if (!name.includes(filterChar)) {
                        return false;
                      }
                      name = name.replace(filterChar, '');
                    }
                    return true;
                  })
                : items
            );
          }, 300);
        })) as ComboBoxItem[];

        return {
          items: json
        };
      }
    });

    return (
      <ComboBox items={list.items} inputValue={list.filterText} onInputChange={list.setFilterText}>
        <Label style={{display: 'block'}}>Test</Label>
        <div style={{display: 'flex'}}>
          <Input />
          <Button>
            <span aria-hidden="true" style={{padding: '0 2px'}}>
              ▼
            </span>
          </Button>
        </div>
        <Popover placement="bottom end">
          <ListBox<ComboBoxItem> className={styles.menu}>
            {item => <MyListBoxItem>{item.name}</MyListBoxItem>}
          </ListBox>
        </Popover>
      </ComboBox>
    );
  }
};

export const ComboBoxAsyncInitiallyEmptyExample: ComboBoxStory = {
  render: function ComboBoxAsyncInitiallyEmptyExample() {
    let list = useAsyncList<ComboBoxItem>({
      async load({filterText}) {
        if (!filterText) {
          return {items: []};
        }

        let json = (await new Promise(resolve => {
          setTimeout(() => {
            resolve(
              items.filter(item => {
                let name = item.name.toLowerCase();
                for (let filterChar of filterText.toLowerCase()) {
                  if (!name.includes(filterChar)) {
                    return false;
                  }
                  name = name.replace(filterChar, '');
                }
                return true;
              })
            );
          }, 300);
        })) as ComboBoxItem[];

        return {
          items: json
        };
      }
    });

    return (
      <ComboBox items={list.items} inputValue={list.filterText} onInputChange={list.setFilterText}>
        <Label style={{display: 'block'}}>
          Initially Empty Async Search (type &quot;F&quot; or &quot;B&quot;)
        </Label>
        <div style={{display: 'flex'}}>
          <Input />
          <Button>
            <span aria-hidden="true" style={{padding: '0 2px'}}>
              ▼
            </span>
          </Button>
        </div>
        <Popover placement="bottom end">
          <ListBox<ComboBoxItem> className={styles.menu}>
            {item => <MyListBoxItem>{item.name}</MyListBoxItem>}
          </ListBox>
        </Popover>
      </ComboBox>
    );
  }
};

export const ComboBoxImeExample: ComboBoxStory = {
  render: () => (
    <ComboBox>
      <Label style={{display: 'block'}}>IME Test</Label>
      <div style={{display: 'flex'}}>
        <Input />
        <Button>
          <span aria-hidden="true" style={{padding: '0 2px'}}>
            ▼
          </span>
        </Button>
      </div>
      <Popover placement="bottom end">
        <ListBox data-testid="combo-box-list-box" className={styles.menu}>
          <MyListBoxItem>にほんご</MyListBoxItem>
          <MyListBoxItem>ニホンゴ</MyListBoxItem>
          <MyListBoxItem>ﾆﾎﾝｺﾞ</MyListBoxItem>
          <MyListBoxItem>日本語</MyListBoxItem>
          <MyListBoxItem>123</MyListBoxItem>
          <MyListBoxItem>１２３</MyListBoxItem>
        </ListBox>
      </Popover>
    </ComboBox>
  )
};

let manyItems = [...Array(10000)].map((_, i) => ({id: i, name: `Item ${i}`}));

const VirtualizedComboBoxRender = (args: ComboBoxProps<any> & {isLoading: boolean}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const {contains} = useFilter({sensitivity: 'base'});
  const filteredItems = useMemo(() => {
    return manyItems.filter(item => contains(item.name, searchTerm));
  }, [searchTerm, contains]);

  return (
    <ComboBox items={filteredItems} inputValue={searchTerm} onInputChange={setSearchTerm}>
      <Label style={{display: 'block'}}>Test</Label>
      <div style={{display: 'flex'}}>
        <Input />
        <Button>
          <span aria-hidden="true" style={{padding: '0 2px'}}>
            ▼
          </span>
        </Button>
      </div>
      <Popover>
        <Virtualizer layout={ListLayout} layoutOptions={{rowHeight: 25}}>
          <ListBox className={styles.menu}>
            <Collection items={filteredItems}>
              {(item: any) => <MyListBoxItem>{item.name}</MyListBoxItem>}
            </Collection>
            <MyListBoxLoaderIndicator isLoading={args.isLoading} />
          </ListBox>
        </Virtualizer>
      </Popover>
    </ComboBox>
  );
};

export const VirtualizedComboBox: StoryObj<typeof VirtualizedComboBoxRender> = {
  render: args => <VirtualizedComboBoxRender {...args} />,
  args: {
    isLoading: false
  }
};

let renderEmptyState = () => {
  return <div style={{height: 30, width: '100%'}}>No results</div>;
};

interface Character {
  name: string;
  height: number;
  mass: number;
  birth_year: number;
}

const AsyncVirtualizedDynamicComboboxRender = (props: {delay: number}): JSX.Element => {
  let list = useAsyncList<Character>({
    async load({signal, cursor, filterText}) {
      if (cursor) {
        cursor = cursor.replace(/^http:\/\//i, 'https://');
      }

      await new Promise(resolve => setTimeout(resolve, props.delay));
      let res = await fetch(cursor || `https://swapi.py4e.com/api/people/?search=${filterText}`, {
        signal
      });
      let json = await res.json();

      return {
        items: json.results,
        cursor: json.next
      };
    }
  });

  return (
    <ComboBox inputValue={list.filterText} onInputChange={list.setFilterText} allowsEmptyCollection>
      <Label style={{display: 'block'}}>Async Virtualized Dynamic ComboBox</Label>
      <div style={{display: 'flex', position: 'relative'}}>
        <Input />
        {list.isLoading && (
          <LoadingSpinner style={{left: '130px', top: '0px', height: 20, width: 20}} />
        )}
        <Button>
          <span aria-hidden="true" style={{padding: '0 2px'}}>
            ▼
          </span>
        </Button>
      </div>
      <Popover>
        <Virtualizer layout={ListLayout} layoutOptions={{rowHeight: 25, loaderHeight: 30}}>
          <ListBox<Character> className={styles.menu} renderEmptyState={renderEmptyState}>
            <Collection items={list.items}>
              {item => <MyListBoxItem id={item.name}>{item.name}</MyListBoxItem>}
            </Collection>
            <MyListBoxLoaderIndicator
              isLoading={list.loadingState === 'loadingMore'}
              onLoadMore={list.loadMore}
            />
          </ListBox>
        </Virtualizer>
      </Popover>
    </ComboBox>
  );
};

export const AsyncVirtualizedDynamicCombobox: StoryObj<
  typeof AsyncVirtualizedDynamicComboboxRender
> = {
  render: args => <AsyncVirtualizedDynamicComboboxRender {...args} />,
  args: {
    delay: 50
  }
};

const MyListBoxLoaderIndicator = props => {
  return (
    <ListBoxLoadMoreItem style={{height: 30, width: '100%'}} {...props}>
      <LoadingSpinner style={{height: 20, width: 20, position: 'unset'}} />
    </ListBoxLoadMoreItem>
  );
};

export const WithCreateOption = {
  render: function WithCreateOption() {
    let [inputValue, setInputValue] = useState('');

    return (
      <ComboBox allowsEmptyCollection inputValue={inputValue} onInputChange={setInputValue}>
        <Label style={{display: 'block'}}>Favorite Animal</Label>
        <div style={{display: 'flex'}}>
          <Input />
          <Button>
            <span aria-hidden="true" style={{padding: '0 2px'}}>
              ▼
            </span>
          </Button>
        </div>
        <Popover placement="bottom end">
          <ListBox data-testid="combo-box-list-box" className={styles.menu}>
            {inputValue.length > 0 && (
              <MyListBoxItem onAction={() => alert('hi')}>{`Create "${inputValue}"`}</MyListBoxItem>
            )}
            <MyListBoxItem>Aardvark</MyListBoxItem>
            <MyListBoxItem>Cat</MyListBoxItem>
            <MyListBoxItem>Dog</MyListBoxItem>
            <MyListBoxItem>Kangaroo</MyListBoxItem>
            <MyListBoxItem>Panda</MyListBoxItem>
            <MyListBoxItem>Snake</MyListBoxItem>
          </ListBox>
        </Popover>
      </ComboBox>
    );
  }
};

export const WithPopoverContent = {
  render: function WithPopoverContent() {
    let [selectedKey, setSelectedKey] = useState<Key | null>(null);

    return (
      <ComboBox selectedKey={selectedKey} onSelectionChange={setSelectedKey}>
        <Label style={{display: 'block'}}>Favorite Animal</Label>
        <div style={{display: 'flex'}}>
          <Input />
          <Button>
            <span aria-hidden="true" style={{padding: '0 2px'}}>
              ▼
            </span>
          </Button>
        </div>
        <Popover
          placement="bottom start"
          style={{padding: 12, background: 'Canvas', border: '1px solid gray'}}>
          <div style={{display: 'flex', gap: 24, marginBottom: 8}}>
            <Button onPress={() => setSelectedKey(null)}>Reset selection</Button>
            <button type="button">Native button</button>
          </div>
          <p style={{margin: '0 0 8px'}}>
            Pressing the padding, this text, or the buttons keeps the popover open.
          </p>
          <input
            aria-label="Note"
            placeholder="A field that takes focus"
            style={{marginBottom: 8}}
          />
          <ListBox data-testid="combo-box-list-box" className={styles.menu}>
            <MyListBoxItem id="cat">Cat</MyListBoxItem>
            <MyListBoxItem id="dog">Dog</MyListBoxItem>
            <MyListBoxItem id="kangaroo">Kangaroo</MyListBoxItem>
          </ListBox>
        </Popover>
      </ComboBox>
    );
  }
};

export const ComboBoxListBoxItemWithAriaLabel: ComboBoxStory = {
  render: () => (
    <ComboBox name="combo-box-example" data-testid="combo-box-example" allowsEmptyCollection>
      <Label style={{display: 'block'}}>Test</Label>
      <div style={{display: 'flex'}}>
        <Input />
        <Button>
          <span aria-hidden="true" style={{padding: '0 2px'}}>
            ▼
          </span>
        </Button>
      </div>
      <Popover placement="bottom end">
        <ListBox
          renderEmptyState={renderEmptyState}
          data-testid="combo-box-list-box"
          className={styles.menu}>
          <MyListBoxItem aria-label="Item Foo" textValue="Foo">
            Item <b>Foo</b>
          </MyListBoxItem>
          <MyListBoxItem aria-label="Item Bar" textValue="Bar">
            Item <b>Bar</b>
          </MyListBoxItem>
          <MyListBoxItem aria-label="Item Baz" textValue="Baz">
            Item <b>Baz</b>
          </MyListBoxItem>
        </ListBox>
      </Popover>
    </ComboBox>
  )
};

export const MultiSelectComboBox: ComboBoxStory = {
  render: () => (
    <ComboBox allowsEmptyCollection selectionMode="multiple" defaultItems={usStateOptions}>
      <Label style={{display: 'block'}}>Test</Label>
      <Group style={{display: 'flex', width: 300, flexWrap: 'wrap', border: '1px solid gray'}}>
        <ComboBoxStateContext.Consumer>
          {state =>
            state && (
              <TagGroup
                aria-label="Selected states"
                items={state.selectedItems.map(item => item.value)}
                onRemove={keys => {
                  // Remove keys from ComboBox state.
                  if (Array.isArray(state.value)) {
                    state.setValue(state.value.filter(k => !keys.has(k)));
                  }
                }}>
                {item => <Tag>{item.name}</Tag>}
              </TagGroup>
            )
          }
        </ComboBoxStateContext.Consumer>
        <Input placeholder="Select an item" style={{border: 'none', width: 80, flex: 1}} />
        <Button>
          <span aria-hidden="true" style={{padding: '0 2px'}}>
            ▼
          </span>
        </Button>
      </Group>
      <Popover>
        <ListBox<{name: string}>
          renderEmptyState={renderEmptyState}
          data-testid="combo-box-list-box"
          className={styles.menu}
          style={{width: 'var(--trigger-width)'}}>
          {item => <MyListBoxItem>{item.name}</MyListBoxItem>}
        </ListBox>
      </Popover>
    </ComboBox>
  )
};

const usStateOptions = [
  {id: 'AL', name: 'Alabama'},
  {id: 'AK', name: 'Alaska'},
  {id: 'AS', name: 'American Samoa'},
  {id: 'AZ', name: 'Arizona'},
  {id: 'AR', name: 'Arkansas'},
  {id: 'CA', name: 'California'},
  {id: 'CO', name: 'Colorado'},
  {id: 'CT', name: 'Connecticut'},
  {id: 'DE', name: 'Delaware'},
  {id: 'DC', name: 'District Of Columbia'},
  {id: 'FM', name: 'Federated States Of Micronesia'},
  {id: 'FL', name: 'Florida'},
  {id: 'GA', name: 'Georgia'},
  {id: 'GU', name: 'Guam'},
  {id: 'HI', name: 'Hawaii'},
  {id: 'ID', name: 'Idaho'},
  {id: 'IL', name: 'Illinois'},
  {id: 'IN', name: 'Indiana'},
  {id: 'IA', name: 'Iowa'},
  {id: 'KS', name: 'Kansas'},
  {id: 'KY', name: 'Kentucky'},
  {id: 'LA', name: 'Louisiana'},
  {id: 'ME', name: 'Maine'},
  {id: 'MH', name: 'Marshall Islands'},
  {id: 'MD', name: 'Maryland'},
  {id: 'MA', name: 'Massachusetts'},
  {id: 'MI', name: 'Michigan'},
  {id: 'MN', name: 'Minnesota'},
  {id: 'MS', name: 'Mississippi'},
  {id: 'MO', name: 'Missouri'},
  {id: 'MT', name: 'Montana'},
  {id: 'NE', name: 'Nebraska'},
  {id: 'NV', name: 'Nevada'},
  {id: 'NH', name: 'New Hampshire'},
  {id: 'NJ', name: 'New Jersey'},
  {id: 'NM', name: 'New Mexico'},
  {id: 'NY', name: 'New York'},
  {id: 'NC', name: 'North Carolina'},
  {id: 'ND', name: 'North Dakota'},
  {id: 'MP', name: 'Northern Mariana Islands'},
  {id: 'OH', name: 'Ohio'},
  {id: 'OK', name: 'Oklahoma'},
  {id: 'OR', name: 'Oregon'},
  {id: 'PW', name: 'Palau'},
  {id: 'PA', name: 'Pennsylvania'},
  {id: 'PR', name: 'Puerto Rico'},
  {id: 'RI', name: 'Rhode Island'},
  {id: 'SC', name: 'South Carolina'},
  {id: 'SD', name: 'South Dakota'},
  {id: 'TN', name: 'Tennessee'},
  {id: 'TX', name: 'Texas'},
  {id: 'UT', name: 'Utah'},
  {id: 'VT', name: 'Vermont'},
  {id: 'VI', name: 'Virgin Islands'},
  {id: 'VA', name: 'Virginia'},
  {id: 'WA', name: 'Washington'},
  {id: 'WV', name: 'West Virginia'},
  {id: 'WI', name: 'Wisconsin'},
  {id: 'WY', name: 'Wyoming'}
];

export const InModal: ComboBoxStory = {
  render: () => (
    <DialogTrigger>
      <Button>Open modal</Button>
      <ModalOverlay
        style={{
          position: 'fixed',
          zIndex: 100,
          top: 0,
          left: 0,
          bottom: 0,
          right: 0,
          background: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}>
        <Modal
          style={({isEntering}) => ({
            background: 'Canvas',
            color: 'CanvasText',
            border: '1px solid gray',
            padding: 30,
            transform: isEntering ? 'scale(0.8)' : 'scale(1)',
            transition: 'transform 400ms'
          })}>
          <Dialog>
            <ComboBox
              name="combo-box-example"
              data-testid="combo-box-example"
              allowsEmptyCollection>
              <Label style={{display: 'block'}}>Test</Label>
              <Group style={{display: 'flex'}}>
                <Input />
                <Button>
                  <span aria-hidden="true" style={{padding: '0 2px'}}>
                    ▼
                  </span>
                </Button>
              </Group>
              <Popover>
                <ListBox
                  renderEmptyState={renderEmptyState}
                  data-testid="combo-box-list-box"
                  className={styles.menu}
                  style={{width: 'var(--trigger-width)'}}>
                  <MyListBoxItem>Foo</MyListBoxItem>
                  <MyListBoxItem>Bar</MyListBoxItem>
                  <MyListBoxItem>Baz</MyListBoxItem>
                  <MyListBoxItem href="http://google.com">Google</MyListBoxItem>
                  <MyListBoxLoaderIndicator />
                </ListBox>
              </Popover>
            </ComboBox>
            <Button slot="close">Close</Button>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </DialogTrigger>
  )
};

let disabledFirstItems: (ComboBoxItem & {isDisabled: boolean})[] = [
  ...Array.from({length: 15}, (_, i) => ({
    id: `disabled-${i + 1}`,
    name: `Disabled ${i + 1}`,
    isDisabled: true
  })),
  {id: 'cat', name: 'Cat', isDisabled: false},
  {id: 'dog', name: 'Dog', isDisabled: false},
  {id: 'kangaroo', name: 'Kangaroo', isDisabled: false}
];

export const ComboBoxScrollToFirstEnabledItem: ComboBoxStory = {
  render: () => (
    <ComboBox defaultItems={disabledFirstItems}>
      <Label style={{display: 'block'}}>Favorite Animal</Label>
      <div style={{display: 'flex'}}>
        <Input />
        <Button>
          <span aria-hidden="true" style={{padding: '0 2px'}}>
            ▼
          </span>
        </Button>
      </div>
      <Popover>
        <ListBox className={styles.menu} style={{maxHeight: 200, overflow: 'auto'}}>
          {(item: ComboBoxItem & {isDisabled: boolean}) => (
            <MyListBoxItem isDisabled={item.isDisabled}>{item.name}</MyListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  ),
  parameters: {
    description: {
      data: 'Focus the input and press ArrowDown. Focus moves to "Cat", the first enabled option, and the list should scroll so "Cat" is visible. Check with StrictMode both on and off (see #10690).'
    }
  }
};
