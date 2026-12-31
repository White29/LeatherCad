import {Component, input} from '@angular/core';

// All glyphs share a 24-unit view box. Buttons provide their own accessible names.
const paths = {
  visible: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  lock: 'M6 10h12v10H6z M8.5 10V7a3.5 3.5 0 0 1 7 0v3',
  layers: 'M4 8h13v12H4z M7 8V4h13v12h-3',
  fileUpload: 'M6 3.5h8l4.5 4.7V20.5H6z M14 3.5v5h4.5 M12 17v-6 M9 14l3-3 3 3',
  project: 'M3.3 6h6l2 2h9.4v11H3.3z M9 14h6m-3-3v6',
  clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M12 7v5l3 2',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M15.1 15.1l4.5 4.5',
  filter: 'M4 5h16l-6.3 7v6l-3.4 2v-8z',
  sort: 'M8 4v16 M5 7l3-3 3 3 M16 20V4 M13 17l3 3 3-3',
  arrowUpRight: 'M6 18 18 6 M8 6h10v10',
  home: 'M3.5 11 12 3.8 20.5 11 M6.5 9.5V20h11V9.5 M10 20v-6h4v6',
  grid: 'M4 4h16v16H4z M4 9.3h16 M4 14.7h16 M9.3 4v16 M14.7 4v16',
  new: 'M6 3.5h8l4.5 4.7V20.5H6z M14 3.5v5h4.5',
  save: 'M4.5 4h13l2.5 2.6V20H4.5z M8 4v5h8V4 M8 20v-7h9v7',
  saveAs: 'M11 20H4.5V4H17l3 3v3 M8 4v5h8V4 M12.5 17.4l6.9-6.9 2.2 2.2-6.9 6.9-3.1.9z',
  open: 'M3.3 18.5V5.8h6l2 2.3h8v3 M3.3 18.5l2.8-7.4h15l-2.7 7.4z',
  undo: 'M8.5 5.5 3.8 10l4.7 4.5 M4.5 10h8.8c4.3 0 6.7 2.4 6.7 6.2v1.6',
  theme: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M12 3.5v17 M15 5v14 M17.5 7v10',
  cursor: 'M5.2 3.3 18.8 13l-6.1 1-3.2 5.8z',
  fit: 'M10.5 3.7a6.8 6.8 0 1 0 0 13.6 6.8 6.8 0 0 0 0-13.6z M15.5 15.5l5 5 M7.6 10V7.6h2.5 M13.4 10.8v2.6H11',
  pan: 'M8.2 13.7V6.4a1.4 1.4 0 0 1 2.8 0v5.1-7.3a1.4 1.4 0 0 1 2.8 0v7.3-6.1a1.4 1.4 0 1 1 2.8 0v6.2-3.7a1.4 1.4 0 1 1 2.8 0v6.4c0 3.6-2 6.3-5.3 6.3h-1.6c-2.2 0-3.5-1-4.8-2.8l-3.4-4.5a1.5 1.5 0 0 1 2.2-2z',
  rectangle: 'M3.5 5.5h17v13h-17z',
  circle: 'M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4z',
  line: 'M6.3 17.7 17.7 6.3 M3.2 17.3h3.5v3.5H3.2z M17.3 3.2h3.5v3.5h-3.5z',
  fillet: 'M4 20v-6a10 10 0 0 1 10-10h6 M4 8V4h4',
  contour: 'M4 4.5h16v15H4z M7.5 8h9v8h-9z',
  holes: 'M6 15a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z M12 9a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z M18 3a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z',
  knife: 'M9 11V6.5h12.5C20.3 12.1 15.9 16 9 16 M9 11H4a2 2 0 0 0-2 2v1a2 2 0 0 0 2 2h5z M5.5 13.5h.01',
  symmetry: 'M12 3v3 M12 9v3 M12 15v3 M12 21v.01 M8 5 3 19h5z M16 5l5 14h-5z',
  dimension: 'M3.5 5v14 M20.5 5v14 M4 12h16 M8 8.5 4 12l4 3.5 M16 8.5l4 3.5-4 3.5',
  link: 'M9.5 14.5l5-5 M8 11l-2.1 2.1a3.7 3.7 0 0 0 5.2 5.2l2.4-2.4 M10.5 8.1l2.4-2.4a3.7 3.7 0 0 1 5.2 5.2L16 13',
  template: 'M5 8h12.5v12H5z M8.5 8V4h12v12h-3 M8 12.5h6',
  resize: 'M4 9V4h5 M15 20h5v-5 M4.5 4.5l6 6 M19.5 19.5l-6-6',
  close: 'M6 6 18 18 M18 6 6 18',
  delete: 'M4.7 6.5h14.6 M9 6.5V4h6v2.5 M6.8 6.5l.8 13H16.4l.8-13 M10.3 10v6 M13.7 10v6'
} as const;

export type EditorIconName = keyof typeof paths;

@Component({
  selector: 'lc-icon',
  standalone: true,
  host: {'aria-hidden': 'true'},
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" focusable="false">
    <path [attr.d]="paths[name()]" [attr.transform]="name()==='knife'?'rotate(-45 12 12)':null"/>
  </svg>`,
  styles: [`:host, svg { display: block; width: var(--icon-size, 20px); height: var(--icon-size, 20px); }`]
})
export class EditorIcon {
  readonly name = input.required<EditorIconName>();
  protected readonly paths = paths;
}
