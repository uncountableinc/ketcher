/****************************************************************************
 * Copyright 2021 EPAM Systems
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *    https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 ***************************************************************************/

import { type FC, useState, useEffect, useTransition } from 'react';
import type { Struct } from 'ketcher-core';
import type { IStructRenderProps } from 'components';
import clsx from 'clsx';
import classes from './TemplateTable.module.less';
import TemplateItem from './TemplateItem';

export interface Template {
  struct: Struct;
  props: {
    atomid: number;
    bondid: number;
    group: string;
    prerender?: string;
    abbreviation?: string;
    name: string;
  };
}

interface TemplateTableProps {
  templates: ReadonlyArray<Template>;
  selected: Template | null;
  onSelect: (tmpl: Template) => void;
  onDelete?: (tmpl: Template) => void;
  onAttach?: (tmpl: Template) => void;
  titleRows?: 1 | 2;
  renderOptions?: IStructRenderProps['options'];
}

// Render all tiles immediately to keep accordion height stable,
// then progressively mount heavy SVG previews with low-priority updates.
const INITIAL_PREVIEW_COUNT = 4;
const PREVIEW_BATCH_SIZE = 4;
const PREVIEW_IDLE_TIMEOUT_MS = 100;

const getInitialPreviewCount = (templateCount: number) =>
  Math.min(INITIAL_PREVIEW_COUNT, templateCount);

const TemplateTable: FC<TemplateTableProps> = (props) => {
  const {
    templates,
    selected,
    onSelect,
    onDelete,
    onAttach,
    titleRows = 2,
    renderOptions,
  } = props;

  const [prevTemplates, setPrevTemplates] = useState(templates);
  const [previewRenderedCount, setPreviewRenderedCount] = useState(() =>
    getInitialPreviewCount(templates.length),
  );
  const [, startTransition] = useTransition();

  if (templates !== prevTemplates) {
    setPrevTemplates(templates);
    setPreviewRenderedCount(getInitialPreviewCount(templates.length));
  }

  useEffect(() => {
    if (previewRenderedCount >= templates.length) {
      return;
    }

    const requestIdle = globalThis.requestIdleCallback;
    if (typeof requestIdle === 'function') {
      const callback = requestIdle(
        () => {
          startTransition(() => {
            setPreviewRenderedCount((prev) =>
              Math.min(prev + PREVIEW_BATCH_SIZE, templates.length),
            );
          });
        },
        { timeout: PREVIEW_IDLE_TIMEOUT_MS },
      );
      return () => {
        globalThis.cancelIdleCallback?.(callback);
      };
    }

    const frameId = globalThis.requestAnimationFrame(() => {
      startTransition(() => {
        setPreviewRenderedCount((prev) =>
          Math.min(prev + PREVIEW_BATCH_SIZE, templates.length),
        );
      });
    });
    return () => globalThis.cancelAnimationFrame(frameId);
  }, [previewRenderedCount, templates.length, startTransition]);

  return (
    <div
      className={clsx(classes.tableContent, {
        [classes.oneRowTitleTable]: titleRows === 1,
        [classes.twoRowsTitleTable]: titleRows !== 1,
      })}
      data-testid="templates-modal"
    >
      {templates.map((tmpl, i) => (
        <TemplateItem
          key={`${tmpl.struct.name}_${i}`}
          tmpl={tmpl}
          index={i}
          isSelected={selected?.struct === tmpl.struct}
          shouldRenderPreview={i < previewRenderedCount}
          renderOptions={renderOptions}
          onSelect={onSelect}
          onDelete={onDelete}
          onAttach={onAttach}
        />
      ))}
    </div>
  );
};

export default TemplateTable;
