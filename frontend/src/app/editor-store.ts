import {InjectionToken, computed, signal} from '@angular/core';
import {createEditorStore} from '../../../editor/editor-store';

export type {Tool, ShapeContextTarget} from '../../../editor/editor-store';
export type EditorStore = ReturnType<typeof createEditorStore>;

/** Angular host for the framework-independent editor. Retains signal tracking. */
export const EditorStore = new InjectionToken<EditorStore>('EditorStore', {
  providedIn: 'root',
  factory: () => createEditorStore({signal, computed})
});
