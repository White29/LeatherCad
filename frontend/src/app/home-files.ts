import type {RecentProject} from './desktop-bridge';

export type FileFilter = 'all' | 'lcad' | 'leathercad' | 'json' | 'other';
export type FileSort = 'modified-desc' | 'modified-asc' | 'name-asc' | 'name-desc' | 'size-desc' | 'size-asc';
export function fileType(name: string): Exclude<FileFilter,'all'> {
  const extension = name.split('.').pop()?.toLowerCase();
  return extension==='lcad' || extension==='leathercad' || extension==='json' ? extension : 'other';
}
const byName=(a:RecentProject,b:RecentProject)=>a.name.localeCompare(b.name,'ru',{numeric:true});
export function availableFiles(files: readonly RecentProject[]): RecentProject[] {
  return files.filter(file=>file.available!==false);
}
export function filterFiles(files: readonly RecentProject[], query: string, filter: FileFilter, sort: FileSort): RecentProject[] {
  const needle=query.trim().toLocaleLowerCase('ru');
  return availableFiles(files).filter(file=>(filter==='all'||fileType(file.name)===filter) &&
    (!needle||[file.name,file.path].some(value=>value.toLocaleLowerCase('ru').includes(needle))))
    .sort((a,b)=>{
      switch(sort){
        case 'modified-desc': return (b.modifiedAt??-1)-(a.modifiedAt??-1)||byName(a,b);
        case 'modified-asc': return (a.modifiedAt??Number.MAX_SAFE_INTEGER)-(b.modifiedAt??Number.MAX_SAFE_INTEGER)||byName(a,b);
        case 'name-asc': return byName(a,b);
        case 'name-desc': return byName(b,a);
        case 'size-desc': return (b.size??-1)-(a.size??-1)||byName(a,b);
        case 'size-asc': return (a.size??Number.MAX_SAFE_INTEGER)-(b.size??Number.MAX_SAFE_INTEGER)||byName(a,b);
      }
    });
}
export function recentlyModified(files: readonly RecentProject[]): RecentProject[] {
  return filterFiles(files.filter(f=>f.modifiedAt!==undefined),'','all','modified-desc').slice(0,3);
}
export function displaySize(size?:number): string {
  if(size===undefined) return '—';
  if(size<1024) return size+' Б';
  const n=size<1024*1024?size/1024:size/1024/1024;
  return new Intl.NumberFormat('ru',{maximumFractionDigits:1}).format(n)+(size<1024*1024?' КБ':' МБ');
}
export function displayDate(date?:number): string {
  return date===undefined?'—':new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',year:'numeric'}).format(date);
}
