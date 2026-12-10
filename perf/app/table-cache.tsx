/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 */

import {
  Button,
  Cell,
  Checkbox,
  Column,
  ColumnResizer,
  ResizableTableContainer,
  Row,
  Table,
  TableBody,
  TableHeader,
  TableLayout,
  Virtualizer
} from 'react-aria-components';
import React, {useState} from 'react';

interface RecordItem {
  id: string;
  index: number;
  name: string;
  owner: string;
  status: string;
  amount: string;
  date: string;
  category: string;
}

export function CachedTableFixture({
  items,
  mode
}: {
  items: RecordItem[];
  mode: 'mount' | 'load' | 'reveal';
}) {
  let [rows, setRows] = useState<RecordItem[]>(mode === 'load' ? [] : items);
  let [visible, setVisible] = useState(mode !== 'reveal');

  return (
    <>
      <div className="collection-toolbar">
        <Button id="table-cache-load" onPress={() => setRows(items)}>
          Load cached rows
        </Button>
        <Button id="table-cache-reveal" onPress={() => setVisible(true)}>
          Reveal table
        </Button>
      </div>
      <div style={{display: visible ? 'block' : 'none'}}>
        <ResizableTableContainer className="measured-table-container" style={{width: 1000}}>
          <Virtualizer
            layout={TableLayout}
            layoutOptions={{estimatedRowHeight: 40, headingHeight: 32}}>
            <Table aria-label="Recent files" className="measured-table" selectionMode="multiple">
              <TableHeader>
                <Column width={40}>
                  <Checkbox slot="selection" aria-label="Select all" />
                </Column>
                <Column id="name" isRowHeader width="2fr" minWidth={200}>
                  Name
                  <ColumnResizer aria-label="Resize name" />
                </Column>
                <Column id="owner" width="1fr" minWidth={100}>
                  Owner
                </Column>
                <Column id="status" width={120}>
                  Status
                </Column>
                <Column id="date" width={120}>
                  Modified
                </Column>
                <Column id="category" width={120}>
                  Type
                </Column>
                <Column id="actions" width={80}>
                  Actions
                </Column>
              </TableHeader>
              <TableBody items={rows}>
                {row => (
                  <Row id={row.id} data-record={row.id}>
                    <Cell>
                      <Checkbox slot="selection" aria-label={`Select ${row.name}`} />
                    </Cell>
                    <Cell>
                      <div>
                        <strong>{row.name}</strong>
                        <span> · {row.category}</span>
                      </div>
                    </Cell>
                    <Cell>
                      <div>{row.owner}</div>
                    </Cell>
                    <Cell>
                      <div>{row.status}</div>
                    </Cell>
                    <Cell>
                      <div>{row.date}</div>
                    </Cell>
                    <Cell>
                      <div>{row.amount}</div>
                    </Cell>
                    <Cell>
                      <Button>More</Button>
                    </Cell>
                  </Row>
                )}
              </TableBody>
            </Table>
          </Virtualizer>
        </ResizableTableContainer>
      </div>
    </>
  );
}
