import {Component, ElementRef, HostListener, ViewChild, computed, effect, inject, signal} from '@angular/core';
import {CadCanvas} from './cad-canvas';
import {isUndoShortcut} from './shortcuts';
import {EditorStore} from './editor-store';
import {EditorIcon} from './editor-icon';
import {Direction, GuideStyle, Shape, TemplateKind, TEMPLATES, templateDimensionsMm, millimetresToCentimetres, displayMillimetres, positive, isEllipse, newDocument} from '../../../core/document';
import {bounds, lengthCm} from '../../../core/geometry';
import {RecentProject} from './desktop-bridge';
import {decodeDocument, encodeDocument} from '../../../core/document-codec';
import {layerLabel} from '../../../core/layers';
import {FileFilter, FileSort, displayDate, displaySize, fileType, filterFiles, recentlyModified} from './home-files';

/** Default size for a new file/project, in model centimetres. */
const DEFAULT_SHEET_WIDTH_CM=30, DEFAULT_SHEET_HEIGHT_CM=20;

@Component({
  selector:'lc-app',
  standalone:true,
  imports:[CadCanvas, EditorIcon],
  templateUrl:'./app.component.html'
})
export class AppComponent {
  readonly desktopAvailable=!!window.leatherCadDesktop;
  readonly home=signal(true);
  readonly settingsOpen=signal(false);
  readonly recentProjects=signal<RecentProject[]>([]);
  readonly filesQuery=signal('');
  readonly fileFilter=signal<FileFilter>('all');
  readonly fileSort=signal<FileSort>('modified-desc');
  readonly filesLoading=signal(false);
  readonly fileBusy=signal(false);
  readonly recentModified=computed(()=>recentlyModified(this.recentProjects()));
  readonly visibleFiles=computed(()=>filterFiles(this.recentProjects(),this.filesQuery(),this.fileFilter(),this.fileSort()));
  readonly displayDate=displayDate;
  readonly displaySize=displaySize;
  readonly fileType=fileType;
  projectName='';
  updateFileSearch(event:Event):void {this.filesQuery.set((event.target as HTMLInputElement).value);}
  updateFileFilter(event:Event):void {this.fileFilter.set((event.target as HTMLSelectElement).value as FileFilter);}
  updateFileSort(event:Event):void {this.fileSort.set((event.target as HTMLSelectElement).value as FileSort);}
  updateProjectName(event:Event):void {this.projectName=(event.target as HTMLInputElement).value;}

  readonly store=inject(EditorStore);
  readonly layerLabel=layerLabel;
  readonly draggedLayer=signal<number | null>(null);
  readonly layerDrop=signal<{id:number; after:boolean} | null>(null);
  private layerPointer: {id:number; pointerId:number; x:number; y:number; row:HTMLElement} | null=null;
  private suppressLayerClick=false;
  readonly templates=Object.entries(TEMPLATES) as [TemplateKind,typeof TEMPLATES[TemplateKind]][];
  readonly templateDimensionsMm=templateDimensionsMm;
  readonly displayMillimetres=displayMillimetres;
  readonly isEllipse=isEllipse;
  readonly drawingTools = [
    {id: 'rectangle', label: 'Прямоугольник'},
    {id: 'circle', label: 'Круг'},
    {id: 'line', label: 'Отрезок'}
  ] as const;
  readonly dialog=signal<'new' | 'project' | 'resize' | 'templates' | null>(null);
  readonly error=signal('');
  readonly closePrompt=signal(false);
  readonly closingSave=signal(false);
  readonly renamingLayer=signal<number | null>(null);
  layerNameDraft='';
  dialogWidth=DEFAULT_SHEET_WIDTH_CM;
  dialogHeight=DEFAULT_SHEET_HEIGHT_CM;
  @ViewChild(CadCanvas) private canvas?: CadCanvas;
  @ViewChild('layerNameInput') set layerNameInput(input: ElementRef<HTMLInputElement> | undefined) {
    if (input) queueMicrotask(()=>{input.nativeElement.focus(); input.nativeElement.select();});
  }

  constructor() {
    window.leatherCadDesktop?.onCloseRequest(()=>{
      if (this.store.dirty()) this.closePrompt.set(true);
      else window.leatherCadDesktop?.approveClose();
    });
    this.store.create(DEFAULT_SHEET_WIDTH_CM,DEFAULT_SHEET_HEIGHT_CM);
    try {
      const theme=localStorage.getItem('leathercad-theme');
      if (theme==='light' || theme==='dark') this.store.theme.set(theme);
      const grid=localStorage.getItem('leathercad-grid');
      if (grid==='off' || grid==='on') this.store.gridVisible.set(grid==='on');
    } catch (error) {
      console.warn('Не удалось прочитать настройки темы',error);
    }
    effect(()=>{
      const theme=this.store.theme();
      const grid=this.store.gridVisible() ? 'on' : 'off';
      try {
        localStorage.setItem('leathercad-theme',theme);
        localStorage.setItem('leathercad-grid',grid);
      } catch (error) {console.warn('Не удалось сохранить настройки интерфейса',error);}
    });
    void this.loadRecents();
  }
  private async loadRecents(): Promise<void> {
    if (!window.leatherCadDesktop) return;
    this.filesLoading.set(true);
    try {this.recentProjects.set(await window.leatherCadDesktop.recent());}
    catch (error) {console.error('Не удалось получить недавние проекты',error);}
    finally {this.filesLoading.set(false);}
  }
  async goHome(): Promise<void> {
    if (this.store.dirty() && !confirm('Вернуться на главный экран без сохранения проекта?')) return;
    try {
      await window.leatherCadDesktop?.reset();
      this.store.create(DEFAULT_SHEET_WIDTH_CM,DEFAULT_SHEET_HEIGHT_CM);
      this.home.set(true);
      this.settingsOpen.set(false);
      this.dialog.set(null);
      await this.loadRecents();
    } catch (error) {
      console.error('Не удалось закрыть проект',error);
      this.error.set('Не удалось закрыть проект');
    }
  }
  async openRecent(project: RecentProject): Promise<void> {
    const desktop=window.leatherCadDesktop;
    if (!desktop || this.fileBusy()) return;
    this.fileBusy.set(true);
    try {
      const file=await desktop.openRecent(project.id);
      decodeDocument(file.text);
      await desktop.acceptOpen(file.token);
      this.store.open(file.text,file.name);
      this.home.set(false);
      this.error.set('');
      await this.loadRecents();
    } catch (error) {
      console.error('Не удалось открыть недавний проект',error);
      this.error.set('Не удалось открыть проект. Проверьте, существует ли файл.');
    } finally {this.fileBusy.set(false);}
  }
  @HostListener('document:keydown',['$event'])
  keyboard(event: KeyboardEvent): void {
    if (this.closePrompt()) {
      if (event.key==='Escape' && !this.closingSave()) this.closePrompt.set(false);
      return;
    }
    if (event.key==='Escape') {
      event.preventDefault();
      if(this.dialog()){this.dialog.set(null);return;}
      if(this.renamingLayer()!==null){this.finishLayerRename(true);return;}
      if(this.home()){this.settingsOpen.set(false);return;}
      this.endLayerDrag();
      if(this.canvas?.closeContextMenu())return;
      if(this.canvas)this.canvas.cancelInteraction();else this.store.cancelCurrentAction();
      return;
    }
    if (this.home()) {
      if(event.ctrlKey && event.key.toLowerCase()==='o' && !this.dialog()) {
        event.preventDefault();
        const input=document.querySelector<HTMLInputElement>('input[type=file]');
        if(input)void this.requestOpen(input);
      }
      return;
    }
    if (event.ctrlKey && event.key.toLowerCase()==='s') {event.preventDefault(); this.save();}
    if (isUndoShortcut(event)) {
      // Let uncommitted dialog and layer-name text keep native text undo.
      if (this.dialog() || this.renamingLayer()!==null) return;
      event.preventDefault();
      this.canvas?.closeContextMenu(); this.canvas?.cancelGuide(); this.canvas?.cancelMarquee(); this.store.undo();
      return;
    }
    if (event.target instanceof HTMLElement && event.target.matches('input, select, textarea')) return;
    if (event.key==='F2' && this.store.shape()) {
      event.preventDefault();
      this.beginLayerRename(this.store.shape()!);
    }
    if (event.key==='Delete') {this.canvas?.closeContextMenu();this.canvas?.cancelGuide();this.canvas?.cancelMarquee();this.store.deleteSelected();}
  }
  /** Mouse activation must not leave a second focused tool highlighted. */
  releaseToolFocus(event:MouseEvent):void {
    if(event.detail===0)return;
    const target=event.target;
    if(target instanceof Element){
      const button=target.closest('.rail-button');
      if(button instanceof HTMLElement&&document.activeElement===button)button.blur();
    }
  }
  showDialog(kind: 'new' | 'project' | 'resize' | 'templates'): void {
    const doc=this.store.document();
    this.dialogWidth=kind==='resize' && doc ? doc.width_cm : DEFAULT_SHEET_WIDTH_CM;
    this.dialogHeight=kind==='resize' && doc ? doc.height_cm : DEFAULT_SHEET_HEIGHT_CM;
    this.error.set('');
    if(kind==='project') this.projectName='';
    this.dialog.set(kind);
  }
  async applyDimensions(): Promise<void> {
    if (!positive(this.dialogWidth) || !positive(this.dialogHeight)) {
      this.error.set('Введите положительные размеры до 100 000 см'); return;
    }
    if (this.dialog()==='project') {
      const name=this.projectName.trim();
      if (!name || name.length>80 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) ||
        /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name)) {
        this.error.set('Введите допустимое имя проекта (до 80 символов)'); return;
      }
      if(this.fileBusy())return;
      this.fileBusy.set(true);
      try {
        const text=encodeDocument(newDocument(this.dialogWidth,this.dialogHeight));
        const desktop=window.leatherCadDesktop;
        if(desktop) {
          const result=await desktop.createProject(name,text);
          if(!result)return;
          this.store.open(text,result.name);
        } else {
          this.store.create(this.dialogWidth,this.dialogHeight);
          this.store.filename.set(name+'.lcad');
        }
        this.home.set(false);
        this.settingsOpen.set(false);
        this.dialog.set(null);
        this.error.set('');
        this.canvas?.resetView();
        await this.loadRecents();
      } catch(error) {
        console.error('Не удалось создать проект',error);
        this.error.set('Не удалось создать проект. Проверьте имя и выбранную папку.');
      } finally {this.fileBusy.set(false);}
      return;
    }
    if (this.dialog()==='new') {
      if (this.store.dirty() && !confirm('Создать новый проект без сохранения текущего?')) return;
      try {
        await window.leatherCadDesktop?.reset();
      } catch (error) {
        console.error('Не удалось создать проект',error);
        this.error.set('Не удалось создать проект'); return;
      }
      this.store.create(this.dialogWidth,this.dialogHeight);
      this.home.set(false);
      this.settingsOpen.set(false);
    } else this.store.resize(this.dialogWidth,this.dialogHeight);
    this.canvas?.resetView();
    this.dialog.set(null);
  }
  async requestOpen(input: HTMLInputElement): Promise<void> {
    const desktop=window.leatherCadDesktop;
    if (!desktop) {input.click(); return;}
    if(this.fileBusy())return;
    this.fileBusy.set(true);
    try {
      const file=await desktop.open();
      if (!file) return;
      if (this.store.dirty() && !confirm('Открыть файл без сохранения текущего проекта?')) return;
      decodeDocument(file.text);
      await desktop.acceptOpen(file.token);
      this.store.open(file.text,file.name);
      this.home.set(false);
      this.settingsOpen.set(false);
      this.canvas?.resetView();
      this.error.set('');
      await this.loadRecents();
    } catch (error) {
      console.error('Не удалось открыть проект',error);
      this.error.set(error instanceof Error ? error.message : 'Не удалось открыть проект');
    } finally {this.fileBusy.set(false);}
  }
  async open(event: Event): Promise<void> {
    const input=event.target as HTMLInputElement, file=input.files?.[0];
    if (!file) return;
    try {
      const text=await file.text();
      if (this.store.dirty() && !confirm('Открыть файл без сохранения текущего проекта?')) return;
      this.store.open(text,file.name);
      this.home.set(false);
      this.settingsOpen.set(false);
      this.canvas?.resetView();
      this.error.set('');
    } catch (error) {
      console.error('Не удалось открыть проект',error);
      this.error.set(error instanceof Error ? error.message : 'Не удалось открыть проект');
    } finally {input.value='';}
  }
  async save(saveAs=false): Promise<void> {
    this.finishLayerRename();
    this.store.finishColorEdit();
    const doc=this.store.document();
    if (!doc) return;
    let text: string;
    try {
      text=encodeDocument(doc);
    } catch (error) {
      console.error('Проект не соответствует формату',error);
      this.error.set('Не удалось сохранить проект. Проверьте параметры фигур.');
      return;
    }
    if (window.leatherCadDesktop) {
      try {
        const result=await window.leatherCadDesktop.save(text,saveAs);
        if (!result) return;
        this.store.filename.set(result.name);
        if (JSON.stringify(this.store.document(),null,2)===text) this.store.dirty.set(false);
        await this.loadRecents();
      } catch (error) {
        console.error('Не удалось сохранить проект',error);
        this.error.set('Не удалось сохранить проект');
      }
      return;
    }
    const blob=new Blob([text],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url; link.download=this.store.filename(); link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    this.store.dirty.set(false);
  }
  startLayerDrag(event: PointerEvent,id: number | undefined): void {
    if (event.button!==0 || id===undefined || this.layerPointer ||
        (event.target as HTMLElement)?.closest('.layer-flag, input, textarea, select')) return;
    this.layerPointer={id,pointerId:event.pointerId,x:event.clientX,y:event.clientY,row:event.currentTarget as HTMLElement};
  }
  private targetLayer(event: PointerEvent): {id:number; after:boolean} | null {
    const row=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('.layer-row');
    const id=Number(row?.dataset['layerId']);
    if (!row || !Number.isSafeInteger(id) || id===this.draggedLayer()) return null;
    const rect=row.getBoundingClientRect();
    return {id,after:event.clientY>=rect.top+rect.height/2};
  }
  @HostListener('document:pointermove',['$event'])
  moveLayerDrag(event: PointerEvent): void {
    const drag=this.layerPointer;
    if (!drag || drag.pointerId!==event.pointerId) return;
    if (this.draggedLayer()===null) {
      if (Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5) return;
      this.finishLayerRename();
      this.draggedLayer.set(drag.id);
      drag.row.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    this.layerDrop.set(this.targetLayer(event));
  }
  @HostListener('document:pointerup',['$event'])
  finishLayerDrag(event: PointerEvent): void {
    const drag=this.layerPointer;
    if (!drag || drag.pointerId!==event.pointerId) return;
    if (this.draggedLayer()!==null) {
      const target=this.targetLayer(event);
      if (target) this.store.moveLayer(drag.id,target.id,target.after);
      this.suppressLayerClick=true;
      setTimeout(()=>{this.suppressLayerClick=false;},0);
    }
    this.endLayerDrag();
  }
  @HostListener('document:pointercancel',['$event'])
  cancelLayerDrag(event: PointerEvent): void {
    if (this.layerPointer?.pointerId===event.pointerId) this.endLayerDrag();
  }
  endLayerDrag(): void {
    const drag=this.layerPointer;
    this.layerPointer=null;
    this.draggedLayer.set(null); this.layerDrop.set(null);
    if (drag?.row.hasPointerCapture(drag.pointerId)) drag.row.releasePointerCapture(drag.pointerId);
  }
  selectLayer(index: number): void {
    if (!this.suppressLayerClick) this.store.selectLayer(index);
  }
  beginLayerRename(shape: Shape): void {
    if (shape.layer_id===undefined) return;
    this.finishLayerRename();
    this.layerNameDraft=layerLabel(shape);
    this.renamingLayer.set(shape.layer_id);
  }
  finishLayerRename(cancel=false): void {
    const id=this.renamingLayer();
    if (id===null) return;
    this.renamingLayer.set(null);
    if (!cancel) this.store.renameLayer(id,this.layerNameDraft);
  }
  layerNameKey(event: KeyboardEvent): void {
    if (event.key!=='Enter' && event.key!=='Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.finishLayerRename(event.key==='Escape');
  }
  async saveAndClose(): Promise<void> {
    if (this.closingSave()) return;
    this.error.set('');
    this.closingSave.set(true);
    try {
      await this.save();
      if (!this.store.dirty()) window.leatherCadDesktop?.approveClose();
    } finally {
      this.closingSave.set(false);
    }
  }
  closeWithoutSaving(): void {
    if (!this.closingSave()) window.leatherCadDesktop?.approveClose();
  }
  @HostListener('window:beforeunload',['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (!window.leatherCadDesktop && this.store.dirty()) {event.preventDefault(); event.returnValue='';}
  }
  chooseTemplate(kind: TemplateKind): void {
    this.store.chooseTemplate(kind); this.dialog.set(null);
  }
  number(event: Event): number {
    return Number((event.target as HTMLInputElement).value.replace(',','.'));
  }
  updateNumber(field: 'thickness' | 'angle' | 'offset' | 'radius', event: Event): void {
    const input=this.number(event);
    const value=field==='radius' ? millimetresToCentimetres(input) : input;
    const valid=field==='angle'  ? Number.isFinite(value) && Math.abs(value)<=1000000 :
      positive(value,field==='offset' ? 1000000 : 100000);
    if (!valid) {this.error.set('Некорректное значение параметра'); return;}
    this.error.set('');
    if (field==='offset') {
      if (this.store.tool()!=='contour' && this.store.shape()?.source_id) this.store.edit({offset_mm:value});
      else this.store.offset=value;
    } else if (field==='radius') this.store.radius=value;
    else {
      const change: Partial<Shape>={[field]:field==='angle' ? ((value%360)+360)%360 : value};
      this.store.edit(change);
    }
  }
  updateSize(axis: 'width' | 'height', event: Event): void {
    const s=this.store.shape(), value=millimetresToCentimetres(this.number(event));
    if (!s || !positive(value)) {this.error.set('Некорректный размер'); return;}
    const [l,t,r,b]=bounds(s.coords);
    this.error.set('');
    if (s.type==='circle'&&!isEllipse(s)) {this.store.setSize(value,value); return;}
    this.store.setSize(axis==='width' ? value : r-l,axis==='height' ? value : b-t);
  }
  updateDirection(event: Event): void {
    const direction=(event.target as HTMLSelectElement).value as Direction;
    if (!['inside','outside','center'].includes(direction)) return;
    this.store.edit({direction});
  }
  updateGuideStyle(event:Event):void {
    this.store.setGuideLayerStyle((event.target as HTMLSelectElement).value as GuideStyle);
  }
  updateColor(event: Event): void {
    const value=(event.target as HTMLInputElement).value.trim();
    const match=/^#?([0-9a-f]{6})$/i.exec(value);
    if (match) this.store.setSelectedColor('#'+match[1]);
  }
  finishColor(event: Event): void {
    this.store.finishColorEdit();
    const input=event.target as HTMLInputElement;
    input.value=this.color();
  }
  updateSide(event: Event): void {
    const outward=(event.target as HTMLSelectElement).value==='outside';
    if (this.store.tool()!=='contour' && this.store.shape()?.source_id) this.store.edit({offset_outward:outward});
    else this.store.outward=outward;
  }
  size(axis: 'width' | 'height'): number {
    const s=this.store.shape();
    if (!s) return 0;
    const [l,t,r,b]=bounds(s.coords);
    return displayMillimetres(axis==='width' ? r-l : b-t);
  }
  length(): string {
    const s=this.store.shape();
    return s ? (lengthCm(s)*10).toFixed(2).replace('.',',')+' мм' : '—';
  }
  thickness(): number {return this.store.shape()?.thickness ?? this.store.style.thickness;}
  angle(): number {return this.store.shape()?.angle ?? this.store.style.angle;}
  color(): string {return this.store.guideLayerSelected()?this.store.guideAppearance().color:this.store.shape()?.color ?? this.store.style.color;}
  direction(): Direction {return this.store.shape()?.direction ?? this.store.style.direction;}
  offset(): number {return this.store.shape()?.offset_mm ?? this.store.offset;}
  outward(): boolean {return this.store.shape()?.offset_outward ?? this.store.outward;}
}
