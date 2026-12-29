import type {CadDocument} from './document';
import {decodeDocument, encodeDocument} from './document-codec';

/** Every sheet retains the independent version-1 geometry/guide model. */
export interface CadProject {
  pages: CadDocument[];
  activePage: number;
}
export const MAX_PROJECT_PAGES=256;

function checkPageIndex(pages:unknown,active:unknown): asserts pages is unknown[] {
  if(!Array.isArray(pages)||!pages.length||pages.length>MAX_PROJECT_PAGES||
    typeof active!=='number'||!Number.isInteger(active)||active<0||active>=pages.length)
    throw new Error('Некорректный список листов проекта');
}

/** Single-sheet files keep the old format; multi-sheet files use an explicit v2 envelope. */
export function decodeProject(text:string):CadProject {
  const raw:unknown=JSON.parse(text);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Некорректный проект');
  const obj=raw as Record<string,unknown>;
  if(obj['format']!=='LeatherCad')throw new Error('Неподдерживаемый формат проекта');
  if(obj['version']===1)return {pages:[decodeDocument(text)],activePage:0};
  if(obj['version']!==2)throw new Error('Неподдерживаемый формат проекта');
  if(Object.keys(obj).some(k=>!['format','version','pages','active_page'].includes(k)))
    throw new Error('Неизвестные поля проекта');
  const pages=obj['pages'],active=obj['active_page'];
  checkPageIndex(pages,active);
  return {pages:pages.map(page=>decodeDocument(JSON.stringify(page))),activePage:active as number};
}

export function encodeProject(project:CadProject):string {
  checkPageIndex(project.pages,project.activePage);
  if(project.pages.length===1)return encodeDocument(project.pages[0]);
  const text=JSON.stringify({format:'LeatherCad',version:2,pages:project.pages,active_page:project.activePage},null,2);
  decodeProject(text);
  return text;
}
