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

import {
  type FC,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import { KetcherLogger, RenderStruct, type Struct } from 'ketcher-core';
import type { IStructRenderProps } from 'components';
import clsx from 'clsx';
import classes from './TemplateTable.module.less';
import TemplateItem from './TemplateItem';
import {
  type LibraryPreviewsState,
  getLibraryPreviewSource,
} from './libraryPreviews';
import { getTemplateRenderOptions } from './templateRenderOptions';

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
  libraryPreviews?: LibraryPreviewsState;
}

const COLUMN_COUNT = 4;
const TWO_ROW_TITLE_HEIGHT = 147;
const ONE_ROW_TITLE_HEIGHT = 134;
const ROW_WINDOW_MARGIN = 2;
const INITIAL_VISIBLE_ROW_COUNT = 1;
const PREVIEW_BATCH_SIZE = 24;

const getRowHeight = (titleRows: 1 | 2): number =>
  titleRows === 1 ? ONE_ROW_TITLE_HEIGHT : TWO_ROW_TITLE_HEIGHT;

const getRowCount = (templateCount: number): number =>
  Math.ceil(templateCount / COLUMN_COUNT);

const getInitialVisibleRows = (rowCount: number): Set<number> | null =>
  typeof globalThis.IntersectionObserver === 'function'
    ? new Set(
        Array.from(
          { length: Math.min(rowCount, INITIAL_VISIBLE_ROW_COUNT) },
          (_, rowIndex) => rowIndex,
        ),
      )
    : null;

const getVisibleRows = (
  scrollRoot: HTMLElement,
  rowCount: number,
  rowHeight: number,
  tableOffset: number,
): Set<number> => {
  const tableStart = scrollRoot.scrollTop - tableOffset;
  const tableEnd = tableStart + scrollRoot.clientHeight;
  const tableHeight = rowCount * rowHeight;
  const marginHeight = ROW_WINDOW_MARGIN * rowHeight;
  if (tableEnd + marginHeight < 0 || tableStart - marginHeight > tableHeight) {
    return new Set();
  }
  const firstVisibleRow = Math.min(
    Math.max(0, Math.floor(tableStart / rowHeight) - ROW_WINDOW_MARGIN),
    Math.max(0, rowCount - 1),
  );
  const lastVisibleRow = Math.min(
    Math.max(0, rowCount - 1),
    Math.max(0, Math.ceil(tableEnd / rowHeight) + ROW_WINDOW_MARGIN),
  );

  return new Set(
    Array.from(
      { length: Math.max(0, lastVisibleRow - firstVisibleRow + 1) },
      (_, offset) => firstVisibleRow + offset,
    ),
  );
};

const getMountedTemplateIndexes = (
  templateCount: number,
  rowCount: number,
  visibleRows: Set<number> | null,
): number[] => {
  const mountedIndexes: number[] = [];
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    if (visibleRows !== null && !visibleRows.has(rowIndex)) {
      continue;
    }
    const firstTemplateIndex = rowIndex * COLUMN_COUNT;
    const lastTemplateIndex = Math.min(
      firstTemplateIndex + COLUMN_COUNT,
      templateCount,
    );
    for (
      let templateIndex = firstTemplateIndex;
      templateIndex < lastTemplateIndex;
      templateIndex += 1
    ) {
      mountedIndexes.push(templateIndex);
    }
  }
  return mountedIndexes;
};

const TemplateTable: FC<TemplateTableProps> = (props) => {
  const {
    templates,
    selected,
    onSelect,
    onDelete,
    onAttach,
    titleRows = 2,
    renderOptions,
    libraryPreviews,
  } = props;
  const rowHeight = getRowHeight(titleRows);
  const rowCount = getRowCount(templates.length);
  const [previousTemplates, setPreviousTemplates] = useState(templates);
  const [visibleRows, setVisibleRows] = useState<Set<number> | null>(() =>
    getInitialVisibleRows(rowCount),
  );
  const [previewedTemplateIndexes, setPreviewedTemplateIndexes] = useState<
    Set<number>
  >(() => new Set());
  const [, startTransition] = useTransition();
  const containerRef = useRef<HTMLDivElement>(null);
  const visibleRowsRef = useRef<Set<number> | null>(visibleRows);
  const previewedIndexesRef = useRef({
    templates,
    indexes: new Set<number>(),
  });
  const templatesChanged = templates !== previousTemplates;
  const visibleRowsForRender = useMemo(
    () => (templatesChanged ? getInitialVisibleRows(rowCount) : visibleRows),
    [rowCount, templatesChanged, visibleRows],
  );
  const previewedTemplateIndexesForRender = useMemo(
    () => (templatesChanged ? new Set<number>() : previewedTemplateIndexes),
    [previewedTemplateIndexes, templatesChanged],
  );

  if (templatesChanged) {
    setPreviousTemplates(templates);
    setVisibleRows(visibleRowsForRender);
    setPreviewedTemplateIndexes(new Set());
  }

  useEffect(() => {
    visibleRowsRef.current = null;
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const scrollRoot = container.closest<HTMLElement>(
      '[data-template-scroll-root]',
    );
    if (!scrollRoot) {
      visibleRowsRef.current = null;
      setVisibleRows(null);
      return;
    }

    const updateVisibleRows = () => {
      const tableOffset =
        container.getBoundingClientRect().top -
        scrollRoot.getBoundingClientRect().top +
        scrollRoot.scrollTop;
      const nextVisibleRows = getVisibleRows(
        scrollRoot,
        rowCount,
        rowHeight,
        tableOffset,
      );
      const currentVisibleRows = visibleRowsRef.current;
      if (
        currentVisibleRows !== null &&
        currentVisibleRows.size === nextVisibleRows.size &&
        [...currentVisibleRows].every((rowIndex) =>
          nextVisibleRows.has(rowIndex),
        )
      ) {
        return;
      }
      visibleRowsRef.current = nextVisibleRows;
      startTransition(() => setVisibleRows(nextVisibleRows));
    };

    updateVisibleRows();
    scrollRoot.addEventListener('scroll', updateVisibleRows, { passive: true });
    const scrollRootContent = scrollRoot.firstElementChild;
    const resizeObserverConstructor = globalThis.ResizeObserver;
    const resizeObserver =
      scrollRootContent && typeof resizeObserverConstructor === 'function'
        ? new resizeObserverConstructor(updateVisibleRows)
        : null;
    if (resizeObserver && scrollRootContent) {
      resizeObserver.observe(scrollRootContent);
    }

    return () => {
      scrollRoot.removeEventListener('scroll', updateVisibleRows);
      resizeObserver?.disconnect();
    };
  }, [rowCount, rowHeight, startTransition, templates]);

  useEffect(() => {
    if (libraryPreviews?.status === 'loading') {
      return;
    }
    if (previewedIndexesRef.current.templates !== templates) {
      previewedIndexesRef.current = { templates, indexes: new Set() };
    }

    const previewedIndexes = previewedIndexesRef.current.indexes;
    const pendingIndexes = getMountedTemplateIndexes(
      templates.length,
      rowCount,
      visibleRowsForRender,
    ).filter((templateIndex) => !previewedIndexes.has(templateIndex));
    const markPreviewed = (templateIndexes: readonly number[]) => {
      templateIndexes.forEach((templateIndex) =>
        previewedIndexes.add(templateIndex),
      );
      startTransition(() => {
        setPreviewedTemplateIndexes(
          (previousIndexes) =>
            new Set([...previousIndexes, ...templateIndexes]),
        );
      });
    };
    const hasLibraryPreview = (templateIndex: number) =>
      libraryPreviews?.status === 'loaded' &&
      getLibraryPreviewSource(
        libraryPreviews.libraryPreviews,
        templates[templateIndex],
        renderOptions,
      ) !== undefined;

    const staticIndexes = pendingIndexes.filter(hasLibraryPreview);
    const dynamicIndexes = pendingIndexes.filter(
      (templateIndex) => !hasLibraryPreview(templateIndex),
    );
    if (staticIndexes.length > 0) {
      markPreviewed(staticIndexes);
    }
    if (dynamicIndexes.length === 0) {
      return;
    }

    const controller = new AbortController();
    const structs = dynamicIndexes.map(
      (templateIndex) => templates[templateIndex].struct,
    );
    const options = getTemplateRenderOptions(renderOptions);
    RenderStruct.hydrateCache({ structs, options, signal: controller.signal })
      .then((hydration) =>
        hydration.kind === 'aborted' || controller.signal.aborted
          ? undefined
          : RenderStruct.renderBatch({
              structs,
              options,
              chunkSize: PREVIEW_BATCH_SIZE,
              signal: controller.signal,
              onChunk: ({ readyCount }) => {
                if (!controller.signal.aborted) {
                  markPreviewed(dynamicIndexes.slice(0, readyCount));
                }
              },
            }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          KetcherLogger.error('TemplateTable.tsx::renderBatch', error);
          markPreviewed(dynamicIndexes);
        }
      });
    return () => controller.abort();
  }, [
    libraryPreviews,
    renderOptions,
    rowCount,
    startTransition,
    templates,
    visibleRowsForRender,
  ]);
  const rowIndexes =
    visibleRowsForRender === null
      ? Array.from({ length: rowCount }, (_, rowIndex) => rowIndex)
      : [...visibleRowsForRender].sort((first, second) => first - second);

  return (
    <div
      className={clsx(classes.tableContent, {
        [classes.oneRowTitleTable]: titleRows === 1,
        [classes.twoRowsTitleTable]: titleRows !== 1,
      })}
      data-testid="templates-modal"
      ref={containerRef}
      style={{ height: rowCount * rowHeight }}
    >
      {rowIndexes.map((rowIndex) => {
        const firstTemplateIndex = rowIndex * COLUMN_COUNT;
        const lastTemplateIndex = Math.min(
          firstTemplateIndex + COLUMN_COUNT,
          templates.length,
        );

        return (
          <div
            className={classes.tableRow}
            data-template-row={rowIndex}
            key={rowIndex}
            style={{ top: rowIndex * rowHeight }}
          >
            {templates
              .slice(firstTemplateIndex, lastTemplateIndex)
              .map((tmpl, offset) => {
                const templateIndex = firstTemplateIndex + offset;
                return (
                  <TemplateItem
                    key={`${tmpl.struct.name}_${templateIndex}`}
                    tmpl={tmpl}
                    index={templateIndex}
                    isSelected={selected?.struct === tmpl.struct}
                    shouldRenderPreview={previewedTemplateIndexesForRender.has(
                      templateIndex,
                    )}
                    renderOptions={renderOptions}
                    libraryPreviews={libraryPreviews}
                    onSelect={onSelect}
                    onDelete={onDelete}
                    onAttach={onAttach}
                  />
                );
              })}
          </div>
        );
      })}
    </div>
  );
};

export default TemplateTable;
