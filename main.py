import json
import copy
import time
import uuid
from collections import deque
import math
import os
import tkinter as tk
from tkinter import filedialog, messagebox, colorchooser

APP_DIR = os.path.dirname(os.path.abspath(__file__))
APP_ICON = os.path.join(APP_DIR, 'LeatherCAD-app.ico')
DATA_DIR = os.path.abspath(os.environ.get('LEATHERCAD_DATA_DIR', APP_DIR))
PREFS = os.path.join(DATA_DIR, 'settings.json')
RECENTS = os.path.join(DATA_DIR, 'recent_projects.json')
PIXELS_PER_CM = 150
CANVAS_DPI = PIXELS_PER_CM * 2.54
THEMES = {
    'light': {'bg':'#f6f6f4', 'surface':'#ffffff', 'text':'#222321', 'muted':'#777a75', 'border':'#dedfda', 'accent':'#292b28', 'accent_text':'#ffffff'},
    'dark': {'bg':'#1c1d1b', 'surface':'#292b28', 'text':'#eeeeea', 'muted':'#a2a59e', 'border':'#41443e', 'accent':'#eeeeea', 'accent_text':'#20211f'},
}

# Fixed-size reference templates: dimensions and corner radius in millimetres.
TEMPLATES = {
    'card': {'label': 'Банковская карта', 'size_mm': (85.6, 53.98), 'radius_mm': 3.18, 'color': '#c5c9ce'},
    'passport': {'label': 'Паспорт', 'size_mm': (125, 88), 'radius_mm': 0.0, 'color': '#684539'},
    'banknote': {'label': 'Купюра', 'size_mm': (157, 69), 'radius_mm': 0.0, 'color': '#c68a54'},
}


def make_template(kind, cx, cy):
    spec = TEMPLATES[kind]
    w, h = (n/10 for n in spec['size_mm'])
    r = spec['radius_mm']/10
    return {'type': 'rectangle', 'template': kind,
            'coords': [cx-w/2, cy-h/2, cx+w/2, cy+h/2],
            'radii_cm': [r]*4, 'color': spec['color'],
            'thickness': 1.0, 'direction': 'center', 'angle': 0.0}


# Corner order in the rectangle's own unrotated coordinate system: TL, TR, BR, BL.
# Radii are always model-space centimetres, never screen pixels.
def fit_corner_radii(radii, width, height):
    values = [max(0.0, float(r)) for r in radii]
    limits = ((width, values[0]+values[1]), (height, values[1]+values[2]),
              (width, values[2]+values[3]), (height, values[3]+values[0]))
    factor = min([1.0] + [max(0.0, side)/total for side, total in limits if total > 0])
    return [r*factor for r in values]


def rounded_rectangle_path(left, top, right, bottom, radii):
    """Clockwise tangent quarter-circle boundary, sampled for Tk's polygon."""
    radii = fit_corner_radii(radii, right-left, bottom-top)
    vertices = ((left, top, 180), (right, top, 270),
                (right, bottom, 0), (left, bottom, 90))
    signs = ((1, 1), (-1, 1), (-1, -1), (1, -1))
    points = []
    for (x, y, start), (sx, sy), radius in zip(vertices, signs, radii):
        if radius <= 1e-9:
            points.append((x, y))
            continue
        cx, cy = x+sx*radius, y+sy*radius
        steps = max(6, min(128, math.ceil(math.pi/2 * math.sqrt(radius/0.8))))
        for j in range(steps+1):
            t = math.radians(start + 90*j/steps)
            points.append((cx+radius*math.cos(t), cy+radius*math.sin(t)))
    return points


def offset_shape(obj, offset_mm, thickness, outward):
    """Create an independent contour from the nominal model-space boundary."""
    if obj['type'] not in ('rectangle', 'circle'):
        raise ValueError('Выберите замкнутую фигуру: прямоугольник или круг')
    if not math.isfinite(offset_mm) or not 0 < offset_mm <= 1000000:
        raise ValueError('Введите положительный отступ в мм')
    if not math.isfinite(thickness) or not 0 < thickness <= 100000:
        raise ValueError('Введите положительную толщину линии')
    x1, y1, x2, y2 = obj['coords']
    left, right = sorted((x1, x2))
    top, bottom = sorted((y1, y2))
    distance = offset_mm / 10.0 * (1 if outward else -1)
    width, height = right-left+2*distance, bottom-top+2*distance
    if not (width > 1e-9 and height > 1e-9):
        raise ValueError('Отступ слишком большой для этой фигуры')
    coords = [left-distance, top-distance, right+distance, bottom+distance]
    if any(abs(v) > 1000000 for v in coords):
        raise ValueError('Контур выходит за допустимые координаты')
    contour = {'type': obj['type'], 'coords': coords,
               'angle': obj.get('angle', 0), 'color': obj.get('color', '#808080'),
               'thickness': thickness, 'direction': 'center'}
    if obj['type'] == 'rectangle':
        radii = fit_corner_radii(obj.get('radii_cm', [0]*4), right-left, bottom-top)
        # Keep originally sharp corners sharp; offset each existing circular arc.
        radii = [max(0.0, r+distance) if r > 0 else 0.0 for r in radii]
        fitted = fit_corner_radii(radii, width, height)
        if any(abs(a-b)>1e-7 for a,b in zip(radii, fitted)):
            raise ValueError('Отступ слишком большой: дуги соседних углов пересекаются')
        contour['radii_cm'] = fitted
    return contour


def segment_distance(x, y, a, b):
    ax, ay = a; bx, by = b
    dx, dy = bx-ax, by-ay
    length_sq = dx*dx+dy*dy
    t = max(0, min(1, ((x-ax)*dx+(y-ay)*dy)/length_sq)) if length_sq else 0
    return math.hypot(x-ax-t*dx, y-ay-t*dy)


def contour_length_cm(obj):
    """Length of the nominal shape boundary, in model-space centimetres."""
    x1, y1, x2, y2 = obj['coords']
    width, height = abs(x2-x1), abs(y2-y1)
    if obj['type'] == 'line':
        return math.hypot(width, height)
    if obj['type'] == 'circle':
        a, b = width/2, height/2
        if a+b == 0:
            return 0.0
        # Exact for circles; Ramanujan's approximation for legacy elliptical data.
        if a == 0 or b == 0:
            return 4*max(a,b)
        h = ((a-b)/(a+b))**2
        return math.pi*(a+b)*(1+3*h/(10+math.sqrt(4-3*h)))
    radii = fit_corner_radii(obj.get('radii_cm', [0]*4), width, height)
    return 2*(width+height)-(2-math.pi/2)*sum(radii)


class App:
    def __init__(self, root):
        self.root = root
        root.title('LeatherCAD')
        root.geometry('1100x720')
        self.fullscreen = True
        self.restore_fullscreen = False
        root.attributes('-fullscreen', True)
        root.bind('<F11>', self.toggle_fullscreen)
        root.bind('<Map>', self.on_window_map, add='+')
        root.minsize(600, 400)
        try:
            if os.name == 'nt':
                root.iconbitmap(default=APP_ICON)
            root.iconbitmap(APP_ICON)
        except tk.TclError: pass
        self.theme = 'dark'
        try:
            with open(PREFS, encoding='utf-8') as f: self.theme = json.load(f).get('theme', 'dark')
        except (OSError, ValueError, AttributeError): pass
        if self.theme not in THEMES: self.theme = 'dark'
        self.recent_projects = []
        try:
            with open(RECENTS, encoding='utf-8') as f: recent = json.load(f)
            if isinstance(recent, list): self.recent_projects = [p for p in recent if isinstance(p, str) and p]
        except (OSError, ValueError): pass
        self.dimensions = None
        self.path = None
        self.objects = []
        self.undo_history = deque(maxlen=300)
        self.invalid_contours = set()
        self.link_target = None
        self.link_notice = None
        self.drag_snapshot = None
        self.undo_group = None
        self.undo_group_time = 0.0
        self.tool = 'cursor'
        self.template_kind = 'card'
        self.fillet_radius = tk.StringVar(master=root, value='0.5')
        self.fillet_notice = None
        self.contour_offset = tk.StringVar(master=root, value='3')
        self.contour_thickness = tk.StringVar(master=root, value='2')
        self.contour_side = tk.StringVar(master=root, value='Внутрь')
        self.contour_notice = None
        self.selected = None
        self.stats_length = tk.StringVar(master=root, value='—')
        self.prop_generation = 0
        self.pan = [0, 0]
        self.zoom = None
        self.drag = None
        self.style = {'color': '#808080', 'thickness': 2.0, 'direction': 'inside'}
        self.root.bind('<Delete>', self.delete_selected)
        # Use a first-priority bindtag so Entry/Text class bindings cannot consume undo.
        self.root.bind_class('LeatherCadUndo', '<Control-KeyPress>', self.undo_shortcut)
        self.root.bind('<Control-KeyPress>', self.undo_shortcut)
        self.root.bind('<Map>', self.register_undo_widget, add='+')
        self.register_undo_widget()
        self.render()
        self.update_titlebar()

    def register_undo_widget(self, event=None):
        widget = self.root if event is None else event.widget
        # Do not undo the project while a separate modal dialog is open.
        if widget.winfo_toplevel() is not self.root:
            return
        tags = widget.bindtags()
        if 'LeatherCadUndo' not in tags:
            widget.bindtags(('LeatherCadUndo', *tags))

    def undo_shortcut(self, event):
        if not (event.state & 0x4):
            return
        # Windows reports the physical virtual-key code even under a Russian layout.
        # Ctrl+Z is the same key as Ctrl+Ya, whether Tk names it z or Cyrillic_ya.
        keysym = str(event.keysym).lower()
        if ((os.name == 'nt' and event.keycode == 0x5A) or
                keysym in ('z', 'cyrillic_ya', '\u044f') or event.char == '\x1a'):
            return self.undo(event)

    @staticmethod
    def normalize_layers(objects):
        # Older drawings have no layer metadata. Allocate a separate stable
        # layer number for each shape, keeping numbers already stored in the file.
        used = {obj['layer_id'] for obj in objects if 'layer_id' in obj}
        number = max(used, default=0)+1
        for obj in objects:
            if 'layer_id' not in obj:
                while number in used:
                    number += 1
                obj['layer_id'] = number
                used.add(number)
                number += 1
            obj.setdefault('layer_hidden', False)
            obj.setdefault('layer_locked', False)

    def add_shape(self, obj):
        self.normalize_layers(self.objects)
        obj.update(layer_id=max((o['layer_id'] for o in self.objects), default=0)+1,
                   layer_hidden=False, layer_locked=False)
        self.objects.append(obj)
        return len(self.objects)-1

    def shape_visible(self, obj):
        return not obj.get('layer_hidden') and obj.get('shape_id') not in self.invalid_contours

    @staticmethod
    def layer_editable(obj):
        return not obj.get('layer_hidden') and not obj.get('layer_locked')

    def has_locked_dependents(self, obj):
        key = obj.get('shape_id')
        if not key:
            return False
        # A linked contour must not move indirectly while its layer is locked.
        seen, pending = {key}, [key]
        while pending:
            parent = pending.pop()
            for child in self.objects:
                child_id = child.get('shape_id')
                if child.get('source_id') != parent or child_id in seen:
                    continue
                if child.get('layer_locked'):
                    return True
                if child_id:
                    seen.add(child_id)
                    pending.append(child_id)
        return False

    def geometry_editable(self, obj):
        return self.layer_editable(obj) and not self.has_locked_dependents(obj)

    @staticmethod
    def layer_label(obj):
        if obj.get('template') in TEMPLATES:
            return TEMPLATES[obj['template']]['label']
        if obj.get('source_id'):
            return 'Контур'
        return {'rectangle': 'Прямоугольник', 'circle': 'Круг', 'line': 'Отрезок'}.get(obj['type'], 'Фигура')

    def snapshot(self):
        return {'dimensions': self.dimensions, 'objects': copy.deepcopy(self.objects),
                'selected': self.selected, 'style': self.style.copy()}

    def document_changed(self, before):
        return before is not None and (before['dimensions'] != self.dimensions or
                                       before['objects'] != self.objects)

    def finish_undo_group(self, event=None):
        self.undo_group = None
        self.undo_group_time = 0.0

    def record_undo(self, before, group=None):
        if not self.document_changed(before):
            if group is None: self.finish_undo_group()
            return
        now = time.monotonic()
        # A burst of keystrokes in a single live property is one edit.
        if group is None or self.undo_group != group or now-self.undo_group_time > 0.8:
            self.undo_history.append(before)
        self.undo_group = group
        self.undo_group_time = now

    def finish_drag_history(self):
        before = self.drag_snapshot
        self.drag_snapshot = None
        self.record_undo(before)

    def reset_history(self):
        self.undo_history.clear()
        self.drag_snapshot = None
        self.drag = None
        self.finish_undo_group()

    def undo(self, event=None):
        before = self.drag_snapshot
        self.drag_snapshot = None
        self.drag = None
        self.finish_undo_group()
        # Cancel a currently active gesture before undoing a committed action.
        if not self.document_changed(before):
            before = self.undo_history.pop() if self.undo_history else None
        if before is None:
            return 'break'
        self.dimensions = before['dimensions']
        self.objects = before['objects']
        self.selected = before['selected']
        if self.selected is not None and not 0 <= self.selected < len(self.objects):
            self.selected = None
        self.style = before['style']
        if self.tool == 'link_contour':
            self.tool = 'cursor'
            self.link_target = None
            self.link_notice = None
        self.fillet_notice = None
        self.contour_notice = None
        self.render()
        return 'break'

    def toggle_fullscreen(self, event=None):
        self.fullscreen = not self.fullscreen
        self.root.attributes('-fullscreen', self.fullscreen)
        if not self.fullscreen:
            self.root.state('zoomed')
        self.render()
        self.update_titlebar()
        return 'break'

    def minimize_window(self):
        # Tk cannot iconify an override-redirect fullscreen window on Windows.
        self.restore_fullscreen = self.fullscreen
        if self.fullscreen:
            self.root.attributes('-fullscreen', False)
        self.root.iconify()

    def on_window_map(self, event):
        if event.widget is self.root and self.restore_fullscreen and self.root.state() != 'iconic':
            self.restore_fullscreen = False
            self.root.after_idle(lambda: self.root.attributes('-fullscreen', True) if self.fullscreen else None)

    def update_titlebar(self):
        # Windows 11 accepts explicit caption colors; Windows 10 uses dark mode.
        if os.name != 'nt': return
        try:
            import ctypes
            from ctypes import wintypes
            self.root.update_idletasks()
            user32 = ctypes.windll.user32
            user32.GetParent.argtypes = [wintypes.HWND]
            user32.GetParent.restype = wintypes.HWND
            hwnd = user32.GetParent(self.root.winfo_id())
            dwm = ctypes.windll.dwmapi.DwmSetWindowAttribute
            dwm.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
            dwm.restype = ctypes.c_long
            dark = ctypes.c_int(1 if self.theme == 'dark' else 0)
            if dwm(hwnd, 20, ctypes.byref(dark), ctypes.sizeof(dark)) != 0:
                dwm(hwnd, 19, ctypes.byref(dark), ctypes.sizeof(dark))
            c = THEMES[self.theme]
            def colorref(value):
                r, g, b = bytes.fromhex(value.lstrip('#'))
                return ctypes.c_uint(r | (g << 8) | (b << 16))
            for attribute, value in ((35, c['bg']), (36, c['text']), (34, c['border'])):
                color = colorref(value)
                dwm(hwnd, attribute, ctypes.byref(color), ctypes.sizeof(color))
            # Refresh the non-client area without changing the window geometry.
            user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
            user32.SetWindowPos(hwnd, None, 0, 0, 0, 0, 0x0027)
        except (AttributeError, OSError, tk.TclError):
            pass

    def remember_project(self, path):
        path = os.path.abspath(path)
        key = os.path.normcase(os.path.normpath(path))
        self.recent_projects = [p for p in self.recent_projects if os.path.normcase(os.path.normpath(p)) != key]
        self.recent_projects.insert(0, path)
        try:
            with open(RECENTS, 'w', encoding='utf-8') as f:
                json.dump(self.recent_projects, f, ensure_ascii=False, indent=2)
        except OSError:
            messagebox.showwarning('Недавние проекты', 'Не удалось сохранить список проектов. Проверьте доступ на запись в папку приложения.', parent=self.root)

    def recent_directory(self):
        for path in self.recent_projects:
            directory = os.path.dirname(path)
            if os.path.isdir(directory): return directory
        return APP_DIR

    def set_theme(self, theme):
        self.theme = theme
        try:
            os.makedirs(os.path.dirname(PREFS), exist_ok=True)
            with open(PREFS, 'w', encoding='utf-8') as f: json.dump({'theme': theme}, f)
        except OSError: pass
        self.render()
        self.update_titlebar()

    def button(self, parent, text, command, **kwargs):
        c = THEMES[self.theme]
        return tk.Button(parent, text=text, command=command, font=('Segoe UI', 10), bg=c['bg'], fg=c['text'], activebackground=c['border'], activeforeground=c['text'], relief='flat', bd=0, cursor='hand2', padx=12, pady=8, **kwargs)

    def menu(self, button, entries):
        c = THEMES[self.theme]
        menu = tk.Menu(self.root, tearoff=False, bg=c['surface'], fg=c['text'], activebackground=c['border'], activeforeground=c['text'], relief='flat', bd=1, font=('Segoe UI', 10))
        for label, action in entries:
            if label is None: menu.add_separator()
            else: menu.add_command(label=label, command=action)
        try: menu.tk_popup(button.winfo_rootx(), button.winfo_rooty()+button.winfo_height())
        finally: menu.grab_release()

    def render(self):
        # The editor is a persistent workspace. Only actual layout/theme changes
        # require rebuilding it; tool selection, undo and saving refresh in place.
        if (self.dimensions and getattr(self, 'area', None) is not None
                and self.area.winfo_exists()
                and getattr(self, '_layout_theme', None) == self.theme
                and getattr(self, '_layout_fullscreen', None) == self.fullscreen):
            self.refresh_editor()
            return
        self._layout_theme = self.theme
        self._layout_fullscreen = self.fullscreen
        c = THEMES[self.theme]
        for child in self.root.winfo_children(): child.destroy()
        self.root.configure(bg=c['bg'])
        if self.fullscreen:
            title = tk.Frame(self.root, bg=c['bg'], height=36)
            title.pack(fill='x')
            tk.Label(title, text='LeatherCAD', bg=c['bg'], fg=c['text'], font=('Segoe UI', 9)).pack(side='left', padx=16)
            for symbol, command in [('✕', self.root.destroy), ('❐', self.toggle_fullscreen), ('—', self.minimize_window)]:
                tk.Button(title, text=symbol, command=command, bg=c['bg'], fg=c['text'], activebackground=c['border'], activeforeground=c['text'], relief='flat', bd=0, width=5, height=1, cursor='hand2', font=('Segoe UI', 10)).pack(side='right')
        bar = tk.Frame(self.root, bg=c['bg'], height=54)
        bar.pack(fill='x', padx=18, pady=(8, 0))
        tk.Frame(self.root, bg=c['border'], height=1).pack(fill='x', pady=(4, 0))
        if self.dimensions:
            file_btn = self.button(bar, 'Файл', lambda: self.menu(file_btn, [('Создать новый', self.new), ('Открыть…', self.open_file), (None, None), ('Сохранить', self.save), ('Сохранить как…', lambda: self.save(True))]))
            file_btn.pack(side='left')
        settings_btn = self.button(bar, 'Настройки', lambda: self.menu(settings_btn, [('Светлая тема' + ('  ✓' if self.theme == 'light' else ''), lambda: self.set_theme('light')), ('Тёмная тема' + ('  ✓' if self.theme == 'dark' else ''), lambda: self.set_theme('dark'))] + ([(None, None), ('Изменить размер холста…', self.resize)] if self.dimensions else [])))
        settings_btn.pack(side='left')
        if not self.dimensions:
            home = tk.Frame(self.root, bg=c['bg'])
            home.pack(fill='both', expand=True, padx=24, pady=24)
            home.grid_columnconfigure(0, weight=1, uniform='home')
            home.grid_columnconfigure(2, weight=1, uniform='home')
            home.grid_rowconfigure(0, weight=1)
            left = tk.Frame(home, bg=c['bg'])
            left.grid(row=0, column=0, sticky='nsew')
            center = tk.Frame(left, bg=c['bg'])
            center.place(relx=.5, rely=.45, anchor='center')
            tk.Label(center, text='LeatherCAD', bg=c['bg'], fg=c['text'], font=('Segoe UI', 24)).pack(pady=(0, 30))
            tk.Button(center, text='+', command=self.new, font=('Segoe UI', 30), bg=c['surface'], fg=c['text'], activebackground=c['border'], relief='solid', bd=1, width=3, cursor='hand2').pack()
            tk.Label(center, text='Создать файл', bg=c['bg'], fg=c['muted'], font=('Segoe UI', 10)).pack(pady=(12, 0))
            self.button(center, 'Открыть файл…', self.open_file).pack(pady=(22, 0))
            tk.Frame(home, bg=c['border'], width=1).grid(row=0, column=1, sticky='ns')
            right = tk.Frame(home, bg=c['bg'], padx=24, pady=14)
            right.grid(row=0, column=2, sticky='nsew')
            tk.Label(right, text='Недавние проекты', bg=c['bg'], fg=c['text'], font=('Segoe UI', 16)).pack(anchor='w', pady=(0, 16))
            if not self.recent_projects:
                tk.Label(right, text='Здесь появятся открытые и сохранённые проекты', bg=c['bg'], fg=c['muted'], font=('Segoe UI', 9), wraplength=350, justify='left').pack(anchor='w')
            else:
                listing = tk.Frame(right, bg=c['bg'])
                listing.pack(fill='both', expand=True)
                scrollbar = tk.Scrollbar(listing, orient='vertical')
                scrollbar.pack(side='right', fill='y')
                horizontal = tk.Scrollbar(listing, orient='horizontal')
                horizontal.pack(side='bottom', fill='x')
                projects = tk.Listbox(listing, bg=c['bg'], fg=c['text'], selectbackground=c['border'], selectforeground=c['text'], relief='flat', highlightthickness=0, activestyle='none', font=('Segoe UI', 10), yscrollcommand=scrollbar.set, xscrollcommand=horizontal.set)
                projects.pack(side='left', fill='both', expand=True)
                scrollbar.configure(command=projects.yview)
                horizontal.configure(command=projects.xview)
                for path in self.recent_projects:
                    projects.insert('end', os.path.basename(path) + '   —   ' + path)
                def open_recent(event):
                    selected = projects.curselection()
                    if selected: self.open_file(self.recent_projects[selected[0]])
                projects.bind('<ButtonRelease-1>', open_recent)
                projects.bind('<Return>', open_recent)
        else:
            width, height = self.dimensions
            stats = tk.Frame(bar, bg=c['surface'], highlightbackground=c['border'],
                             highlightthickness=1, padx=10, pady=4)
            stats.pack(side='right', padx=(4, 0))
            stats_header = tk.Frame(stats, bg=c['surface'])
            stats_header.pack(anchor='e')
            tk.Label(stats_header, text='Длина контура', bg=c['surface'], fg=c['muted'],
                     font=('Segoe UI', 8)).pack(side='left')
            self.stats_warning = tk.Label(stats_header, bg=c['surface'], fg='#c24141', font=('Segoe UI', 8))
            tk.Label(stats, textvariable=self.stats_length, bg=c['surface'], fg=c['text'],
                     font=('Segoe UI', 10, 'bold'), width=19, anchor='e').pack()
            self.dimensions_label = tk.Label(bar, text=f'{width:g} × {height:g} см', bg=c['bg'], fg=c['muted'], font=('Segoe UI', 9))
            self.dimensions_label.pack(side='right', padx=12)
            self.update_stats()
            workspace = tk.Frame(self.root, bg=c['bg'])
            workspace.pack(fill='both', expand=True, padx=(18, 24), pady=(8, 24))
            toolbar = tk.Frame(workspace, bg=c['bg'])
            toolbar.pack(side='left', fill='y', padx=(0, 8))
            self.tool_buttons = {}
            for name, label in [('cursor', '↖'), ('rectangle', '□'), ('circle', '○'), ('line', '╱'), ('fillet', '╭'), ('contour', '▣')]:
                button = self.button(toolbar, label, lambda n=name: self.select_tool(n), width=3)
                if self.tool == name:
                    button.configure(bg=c['border'])
                button.pack(fill='x', pady=2)
                self.tool_buttons[name] = button
            template_btn = self.button(toolbar, '▧', lambda: self.open_template_menu(template_btn), width=3)
            if self.tool == 'template': template_btn.configure(bg=c['border'])
            template_btn.pack(fill='x', pady=2)
            self.tool_buttons['template'] = template_btn
            def on_template_press(event):
                self.open_template_menu(template_btn)
                return 'break'
            template_btn.bind('<ButtonPress-1>', on_template_press)
            tk.Frame(workspace, bg=c['border'], width=1).pack(side='left', fill='y', padx=(0, 12))
            self.build_layers_panel(workspace)
            content = tk.Frame(workspace, bg=c['bg'])
            content.pack(side='left', fill='both', expand=True)
            # Reserve one fixed-height property strip. At narrow window widths
            # the row scrolls horizontally instead of wrapping or shifting the canvas.
            prop_height = max(36, template_btn.winfo_reqheight()+8)
            strip = tk.Frame(content, bg=c['bg'])
            strip.pack(side='top', fill='x')
            strip.pack_propagate(False)
            self.properties_view = tk.Canvas(strip, bg=c['bg'], height=prop_height,
                highlightthickness=0, borderwidth=0, xscrollincrement=16)
            self.properties_view.pack(side='top', fill='x')
            self.properties_scroll = tk.Scrollbar(strip, orient='horizontal', command=self.properties_view.xview)
            self.properties_view.configure(xscrollcommand=self.properties_scroll.set)
            strip.configure(height=prop_height+self.properties_scroll.winfo_reqheight()+2)
            self.properties = tk.Frame(self.properties_view, bg=c['bg'])
            self.properties_view.create_window(0, 0, window=self.properties, anchor='nw')
            self.properties_view.bind('<Configure>', self.update_properties_scroll)
            self.properties.bind('<Configure>', self.update_properties_scroll)
            self.area = tk.Canvas(content, bg=c['bg'], highlightthickness=0, cursor='arrow' if self.tool == 'cursor' else 'crosshair')
            self.area.pack(side='top', fill='both', expand=True)
            self.show_properties()
            self.refresh_layers()
            self.area.bind('<Configure>', lambda event: self.draw_canvas())
            self.area.bind('<ButtonPress-1>', self.pointer_down)
            self.area.bind('<B1-Motion>', self.pointer_move)
            self.area.bind('<ButtonRelease-1>', self.pointer_up)
            self.area.bind('<ButtonPress-2>', self.pan_start)
            self.area.bind('<B2-Motion>', self.pan_move)
            self.area.bind('<ButtonRelease-2>', self.pan_end)
            self.area.bind('<MouseWheel>', self.mouse_wheel)
            self.area.bind('<Button-4>', self.mouse_wheel)
            self.area.bind('<Button-5>', self.mouse_wheel)
        self.root.title('LeatherCAD' + ((' — ' + os.path.basename(self.path)) if self.path else ''))

    def build_layers_panel(self, workspace):
        c = THEMES[self.theme]
        panel = tk.Frame(workspace, bg=c['surface'], width=252)
        panel.pack(side='right', fill='y', padx=(10, 0))
        panel.pack_propagate(False)
        header = tk.Frame(panel, bg=c['surface'])
        header.pack(fill='x', padx=8, pady=(8, 4))
        tk.Label(header, text='Слои', bg=c['surface'], fg=c['text'],
                 font=('Segoe UI', 11, 'bold')).pack(side='left')
        self.layer_count = tk.Label(header, bg=c['surface'], fg=c['muted'], font=('Segoe UI',9))
        self.layer_count.pack(side='right')
        tk.Frame(panel, height=1, bg=c['border']).pack(fill='x')
        body = tk.Frame(panel, bg=c['surface'])
        body.pack(fill='both', expand=True, padx=4, pady=4)
        self.layers_view = tk.Canvas(body, width=220, bg=c['surface'], highlightthickness=0)
        scrollbar = tk.Scrollbar(body, orient='vertical', command=self.layers_view.yview)
        scrollbar.pack(side='right', fill='y')
        self.layers_view.pack(side='left', fill='both', expand=True)
        self.layers_view.configure(yscrollcommand=scrollbar.set)
        self.layers_content = tk.Frame(self.layers_view, bg=c['surface'])
        self.layers_window = self.layers_view.create_window(0, 0, window=self.layers_content, anchor='nw')
        self.layers_view.bind('<Configure>', self.layout_layers)
        self.layers_content.bind('<Configure>', self.layout_layers)
        self.layers_view.bind('<MouseWheel>', self.scroll_layers)
        self.layers_content.bind('<MouseWheel>', self.scroll_layers)
        self.layer_signature = None
        self.layer_vars = []
        self.layer_rows = {}

    def layout_layers(self, event=None):
        if self.layers_view.winfo_exists():
            self.layers_view.itemconfigure(self.layers_window, width=self.layers_view.winfo_width())
            self.layers_view.configure(scrollregion=self.layers_view.bbox('all') or (0,0,1,1))

    def scroll_layers(self, event):
        steps = int(-event.delta/120) or (-1 if event.delta > 0 else 1)
        self.layers_view.yview_scroll(steps, 'units')
        return 'break'

    def refresh_layers(self):
        if not hasattr(self, 'layers_view') or not self.layers_view.winfo_exists():
            return
        signature = tuple((obj.get('layer_id', i+1), self.layer_label(obj),
                           bool(obj.get('layer_hidden')), bool(obj.get('layer_locked')),
                           i == self.selected) for i,obj in enumerate(self.objects))
        previous = self.layer_signature
        if previous == signature:
            return
        self.layer_signature = signature
        c = THEMES[self.theme]
        # Checkbox clicks, selection, and undo update existing widgets in place.
        # Only a structural change (new/deleted/reordered layer) rebuilds the list.
        if previous is not None and tuple(row[0] for row in previous) == tuple(row[0] for row in signature):
            for i, (old, new) in enumerate(zip(previous, signature)):
                if old == new:
                    continue
                row, button, checkboxes, visible, locked = self.layer_rows[i]
                number, label, hidden, frozen, selected = new
                if old[1] != label:
                    button.configure(text=f'{number}. {label}')
                if old[2] != hidden:
                    if visible.get() != (not hidden):
                        visible.set(not hidden)
                    button.configure(fg=c['muted'] if hidden else c['text'])
                if old[3] != frozen and locked.get() != frozen:
                    locked.set(frozen)
                if old[4] != selected:
                    bg = c['border'] if selected else c['surface']
                    row.configure(bg=bg)
                    button.configure(bg=bg)
                    for box in checkboxes:
                        box.configure(bg=bg, activebackground=bg)
            return
        self.layer_count.configure(text=str(len(self.objects)))
        scroll_pos = self.layers_view.yview()[0]
        for child in self.layers_content.winfo_children():
            child.destroy()
        self.layer_vars = []
        self.layer_rows = {}
        if not self.objects:
            tk.Label(self.layers_content, text='Слои появятся при создании фигур.',
                     bg=c['surface'], fg=c['muted'], wraplength=200,
                     justify='left', font=('Segoe UI',9)).pack(anchor='w', padx=6, pady=8)
        for i in range(len(self.objects)-1, -1, -1):
            obj = self.objects[i]
            bg = c['border'] if i == self.selected else c['surface']
            row = tk.Frame(self.layers_content, bg=bg)
            row.pack(fill='x', pady=(0,2))
            row.grid_columnconfigure(0, weight=1)
            label = f"{obj.get('layer_id', i+1)}. {self.layer_label(obj)}"
            button = tk.Button(row, text=label, anchor='w', wraplength=104,
                               bg=bg, fg=c['muted'] if obj.get('layer_hidden') else c['text'],
                               activebackground=c['border'], activeforeground=c['text'],
                               font=('Segoe UI',9), relief='flat', bd=0, padx=3, pady=5,
                               command=lambda index=i: self.select_layer(index))
            button.grid(row=0, column=0, sticky='ew')
            visible = tk.BooleanVar(value=not obj.get('layer_hidden'))
            locked = tk.BooleanVar(value=bool(obj.get('layer_locked')))
            self.layer_vars.extend((visible, locked))
            checkboxes = []
            for column, title, var, flag in ((1,'Вид',visible,'layer_hidden'),
                                             (2,'Замок',locked,'layer_locked')):
                box = tk.Checkbutton(row, text=title, variable=var, font=('Segoe UI',8),
                    bg=bg, fg=c['text'], selectcolor=c['surface'], activebackground=bg,
                    activeforeground=c['text'], highlightthickness=0, bd=0, padx=0,
                    command=lambda index=i, key=flag: self.toggle_layer(index, key))
                box.grid(row=0,column=column, sticky='e')
                checkboxes.append(box)
            self.layer_rows[i] = (row, button, checkboxes, visible, locked)
            for w in (row, button, *checkboxes):
                w.bind('<MouseWheel>', self.scroll_layers)
        self.layers_content.update_idletasks()
        self.layout_layers()
        self.layers_view.yview_moveto(scroll_pos)

    def select_layer(self, index):
        if not 0 <= index < len(self.objects):
            return
        self.finish_drag_history()
        self.drag = None
        self.tool = 'cursor'
        self.link_target = self.link_notice = None
        self.fillet_notice = self.contour_notice = None
        self.selected = None if self.objects[index].get('layer_hidden') else index
        self.render()

    def toggle_layer(self, index, key):
        if key not in ('layer_hidden','layer_locked') or not 0 <= index < len(self.objects):
            return
        self.finish_drag_history()
        self.drag = None
        self.normalize_layers(self.objects)
        before = self.snapshot()
        obj = self.objects[index]
        obj[key] = not obj.get(key, False)
        if key == 'layer_hidden' and obj[key] and self.selected == index:
            self.selected = None
        if self.tool == 'link_contour' and self.link_target is not None:
            if not self.geometry_editable(self.objects[self.link_target]):
                self.tool = 'cursor'
                self.link_target = self.link_notice = None
        self.record_undo(before)
        self.render()

    def refresh_editor(self):
        c = THEMES[self.theme]
        for name, button in self.tool_buttons.items():
            button.configure(bg=c['border'] if self.tool == name else c['bg'])
        width, height = self.dimensions
        self.dimensions_label.configure(text=f'{width:g} × {height:g} см')
        self.area.configure(cursor='arrow' if self.tool == 'cursor' else 'crosshair')
        self.show_properties()
        self.draw_canvas()
        self.root.title('LeatherCAD' + ((' — ' + os.path.basename(self.path)) if self.path else ''))
        self.area.focus_set()

    def update_properties_scroll(self, event=None):
        view = self.properties_view
        if not view.winfo_exists():
            return
        width = self.properties.winfo_reqwidth() if self.properties.winfo_children() else 0
        available = max(1, view.winfo_width())
        view.configure(scrollregion=(0, 0, max(available, width), view.winfo_height()))
        if width > available:
            if not self.properties_scroll.winfo_manager():
                self.properties_scroll.pack(side='top', fill='x')
        else:
            self.properties_scroll.pack_forget()
            view.xview_moveto(0)

    def open_template_menu(self, button):
        self.menu(button, [(spec['label'], lambda key=key: self.select_template(key))
                           for key, spec in TEMPLATES.items()])

    def select_template(self, kind):
        self.template_kind = kind
        self.select_tool('template')

    def place_template(self, x, y):
        if not (0 <= x <= self.dimensions[0] and 0 <= y <= self.dimensions[1]):
            return
        before = self.snapshot()
        self.selected = self.add_shape(make_template(self.template_kind, x, y))
        self.tool = 'cursor'
        self.drag = None
        self.record_undo(before)
        self.render()

    def select_tool(self, tool):
        self.finish_drag_history()
        self.tool = tool
        self.selected = None
        self.drag = None
        self.fillet_notice = None
        self.contour_notice = None
        self.link_target = None
        self.link_notice = None
        self.render()

    def canvas_geometry(self):
        width, height = self.dimensions
        cw, ch = self.area.winfo_width(), self.area.winfo_height()
        fit = min(max(cw-48, 1)/width, max(ch-48, 1)/height, PIXELS_PER_CM)
        scale = fit if self.zoom is None else self.zoom
        return (cw-width*scale)/2 + self.pan[0], (ch-height*scale)/2 + self.pan[1], scale

    def pan_start(self, event):
        self.pan_drag = (event.x, event.y, self.pan[:])

    def pan_move(self, event):
        if hasattr(self, 'pan_drag') and self.pan_drag:
            x, y, pan = self.pan_drag
            self.pan = [pan[0]+event.x-x, pan[1]+event.y-y]
            self.draw_canvas()

    def pan_end(self, event):
        self.pan_drag = None

    def show_properties(self):
        self.finish_undo_group()
        self.prop_generation += 1
        for child in self.properties.winfo_children(): child.destroy()
        self.properties_view.xview_moveto(0)
        self.root.after_idle(self.update_properties_scroll)
        if self.tool == 'link_contour':
            c = THEMES[self.theme]
            tk.Label(self.properties, text=self.link_notice or
                'Нажмите на границу базовой фигуры, чтобы связать существующий контур.',
                bg=c['bg'], fg=c['text'], font=('Segoe UI', 10)).pack(anchor='w', padx=6, pady=(0,8))
            return
        if self.tool == 'template':
            c = THEMES[self.theme]
            spec = TEMPLATES[self.template_kind]
            width, height = spec['size_mm']
            row = tk.Frame(self.properties, bg=c['bg'])
            row.pack(fill='x', pady=(0, 7))
            tk.Label(row, text=f"Шаблон: {spec['label']} — {width:g} × {height:g} мм",
                     bg=c['bg'], fg=c['text'], font=('Segoe UI', 10, 'bold')).pack(side='left', padx=(6, 12))
            tk.Label(row, text='Нажмите на холсте, чтобы разместить шаблон',
                     bg=c['bg'], fg=c['muted'], font=('Segoe UI', 9)).pack(side='left')
            return
        if self.tool == 'contour':
            c = THEMES[self.theme]
            row = tk.Frame(self.properties, bg=c['bg'])
            row.pack(fill='x', pady=(0, 7))
            def label(text):
                tk.Label(row, text=text, bg=c['bg'], fg=c['text'],
                         font=('Segoe UI', 9)).pack(side='left', padx=(6, 3))
            tk.Label(row, text='Контур', bg=c['bg'], fg=c['text'],
                     font=('Segoe UI', 10, 'bold')).pack(side='left', padx=(6, 12))
            label('Отступ, мм')
            tk.Entry(row, textvariable=self.contour_offset, width=7,
                     font=('Segoe UI', 10)).pack(side='left')
            label('Толщина, px')
            tk.Entry(row, textvariable=self.contour_thickness, width=5,
                     font=('Segoe UI', 10)).pack(side='left')
            label('Тип')
            side = tk.OptionMenu(row, self.contour_side, 'Внутрь', 'Наружу')
            side.configure(width=8, font=('Segoe UI', 9), relief='flat',
                           bg=c['bg'], fg=c['text'], highlightthickness=0)
            side.pack(side='left', padx=4)
            self.contour_status = tk.Label(row, text=self.contour_notice or
                'Выберите фигуру для контура.',
                bg=c['bg'], fg=c['muted'], font=('Segoe UI', 9), anchor='w')
            self.contour_status.pack(side='left', padx=8)
            return
        if self.tool == 'fillet':
            c = THEMES[self.theme]
            row = tk.Frame(self.properties, bg=c['bg'])
            row.pack(fill='x', pady=(0, 7))
            tk.Label(row, text='Скругление углов', bg=c['bg'], fg=c['text'],
                     font=('Segoe UI', 10, 'bold')).pack(side='left', padx=(6, 12))
            tk.Label(row, text='Радиус, см', bg=c['bg'], fg=c['text'],
                     font=('Segoe UI', 9)).pack(side='left', padx=(0, 4))
            tk.Entry(row, textvariable=self.fillet_radius, width=7,
                     font=('Segoe UI', 10)).pack(side='left')
            presets = ('0', '0.1', '0.2', '0.5', '1', '2', '3', '5', '10')
            preset_btn = self.button(row, '▾', lambda: self.menu(preset_btn,
                [(f'{r} см', lambda value=r: self.fillet_radius.set(value)) for r in presets]))
            preset_btn.pack(side='left', padx=(2, 8))
            self.fillet_status = tk.Label(row, text=self.fillet_notice or
                'Клик по точке — скруглить; повторный клик — убрать',
                bg=c['bg'], fg=c['muted'], font=('Segoe UI', 9), anchor='w')
            self.fillet_status.pack(side='left', fill='x', expand=True)
            return
        obj = self.objects[self.selected] if self.selected is not None else None
        if obj is not None and not self.layer_editable(obj):
            c = THEMES[self.theme]
            tk.Label(self.properties, text='Слой заблокирован. Разблокируйте его справа для редактирования.',
                     bg=c['bg'], fg=c['muted'], font=('Segoe UI',10)).pack(anchor='w', padx=6, pady=(0,8))
            return
        if obj is not None and obj.get('source_id') and self.tool == 'cursor':
            self.show_linked_properties(obj)
            return
        kind = obj['type'] if obj else (self.tool if self.tool != 'cursor' else None)
        if not kind: return
        c = THEMES[self.theme]
        generation = self.prop_generation
        base_radii = list(obj.get('radii_cm', [])) if obj else []
        self._switching_measure = False
        row = tk.Frame(self.properties, bg=c['bg'])
        row.pack(fill='x', pady=(0, 7))
        def label(text):
            tk.Label(row, text=text, bg=c['bg'], fg=c['text'], font=('Segoe UI', 9)).pack(side='left', padx=(6, 3))
        def entry(default, key, width=6):
            v = tk.StringVar(value=default)
            field = tk.Entry(row, textvariable=v, width=width, font=('Segoe UI', 9))
            field.pack(side='left')
            field.bind('<FocusOut>', self.finish_undo_group, add='+')
            original_fg = field.cget('fg')
            v.trace_add('write', lambda *_: self.live_property_changed(
                key, v, field, original_fg, obj, generation, base_radii))
            if obj is not None and key in ('width','height','diameter','angle') and not self.geometry_editable(obj):
                field.configure(state='disabled')
            return v
        coords = obj['coords'] if obj else None
        self.prop_width = self.prop_height = self.prop_diameter = None
        if obj is not None and obj.get('template') in TEMPLATES:
            spec = TEMPLATES[obj['template']]
            width, height = spec['size_mm']
            label(f"{spec['label']} — {width:g} × {height:g} мм (фиксировано)")
        elif kind == 'rectangle':
            label('Ширина, см')
            self.prop_width = entry(f'{abs(coords[2]-coords[0]):.12g}' if coords else '', 'width')
            label('Высота, см')
            self.prop_height = entry(f'{abs(coords[3]-coords[1]):.12g}' if coords else '', 'height')
        elif kind == 'circle':
            self.circle_measure = tk.StringVar(value='Диаметр')
            self._circle_measure_previous = 'Диаметр'
            tk.OptionMenu(row, self.circle_measure, 'Диаметр', 'Радиус').pack(side='left')
            label('см')
            self.prop_diameter = entry(f'{abs(coords[2]-coords[0]):.12g}' if coords else '', 'diameter')
            self.circle_measure.trace_add('write', lambda *_: self.change_circle_measure(obj, generation))
        label('Контур, px')
        self.prop_thickness = entry(f"{(obj or self.style).get('thickness', 2):.12g}", 'thickness', 4)
        direction_names = {'inside': 'Внутрь', 'outside': 'Наружу', 'center': 'По центру'}
        self.prop_direction = tk.StringVar(value=direction_names.get(
            (obj or self.style).get('direction', 'inside'), 'Внутрь'))
        if kind != 'line':
            direction = tk.OptionMenu(row, self.prop_direction, 'Внутрь', 'Наружу', 'По центру')
            direction.configure(width=9, font=('Segoe UI', 9), relief='flat', bg=c['bg'], fg=c['text'], highlightthickness=0)
            direction.pack(side='left', padx=4)
            self.prop_direction.trace_add('write', lambda *_: self.live_direction_changed(obj, generation))
        label('Поворот, °')
        self.prop_angle = entry(f"{(obj or self.style).get('angle', 0):.12g}", 'angle', 7)
        self.prop_color = (obj or self.style).get('color', '#808080')
        self.color_button = tk.Button(row, text='Цвет RGB', command=self.choose_color,
            bg=self.prop_color, fg='white' if sum(bytes.fromhex(self.prop_color[1:])) < 380 else 'black', relief='flat', padx=6)
        self.color_button.pack(side='left', padx=4)
        if self.tool == 'cursor' and obj is not None and obj['type'] in ('rectangle','circle') and obj.get('direction') == 'center' and not obj.get('template') and self.geometry_editable(obj):
            self.button(row, 'Связать контур', self.start_existing_link).pack(side='left', padx=4)
        if obj is not None and self.has_locked_dependents(obj):
            tk.Label(row, text='Геометрия защищена замком связанного контура',
                     bg=c['bg'], fg=c['muted'], font=('Segoe UI',9)).pack(side='left', padx=6)

    def show_linked_properties(self, obj):
        c = THEMES[self.theme]
        generation = self.prop_generation
        row = tk.Frame(self.properties, bg=c['bg'])
        row.pack(fill='x', pady=(0,7))
        self.prop_width = self.prop_height = self.prop_diameter = None
        tk.Label(row, text='Связанный контур', bg=c['bg'], fg=c['text'],
                 font=('Segoe UI',10,'bold')).pack(side='left', padx=(6,12))
        def field(label, key, value, width):
            tk.Label(row, text=label, bg=c['bg'], fg=c['text'], font=('Segoe UI',9)).pack(side='left', padx=(6,3))
            var = tk.StringVar(value=f'{value:.12g}')
            widget = tk.Entry(row, textvariable=var, width=width, font=('Segoe UI',9))
            widget.pack(side='left')
            normal = widget.cget('fg')
            widget.bind('<FocusOut>', self.finish_undo_group, add='+')
            def changed(*_):
                if not self.property_target_is_current(obj,generation): return
                if key == 'offset_mm' and not self.geometry_editable(obj): return
                try:
                    value = float(var.get().strip().replace(',','.'))
                    maximum = 1000000 if key == 'offset_mm' else 100000
                    if not math.isfinite(value) or not 0 < value <= maximum: raise ValueError()
                except ValueError:
                    widget.configure(fg='#c24141')
                    return
                widget.configure(fg=normal)
                before = self.snapshot()
                obj[key] = value
                self.record_undo(before, group=(generation,key))
                self.draw_canvas()
            var.trace_add('write',changed)
            if key == 'offset_mm' and not self.geometry_editable(obj):
                widget.configure(state='disabled')
            return var
        self.link_offset = field('Отступ, мм','offset_mm',obj['offset_mm'],7)
        self.prop_thickness = field('Толщина, px','thickness',obj.get('thickness',2),5)
        self.link_side = tk.StringVar(value='Наружу' if obj['offset_outward'] else 'Внутрь')
        side = tk.OptionMenu(row,self.link_side,'Внутрь','Наружу')
        side.pack(side='left',padx=4)
        if not self.geometry_editable(obj):
            side.configure(state='disabled')
        def side_changed(*_):
            if not self.property_target_is_current(obj,generation) or not self.geometry_editable(obj): return
            before = self.snapshot()
            obj['offset_outward'] = self.link_side.get() == 'Наружу'
            self.record_undo(before)
            self.draw_canvas()
        self.link_side.trace_add('write',side_changed)
        self.prop_color = obj.get('color','#808080')
        self.color_button = tk.Button(row, text='Цвет RGB', command=self.choose_color,
            bg=self.prop_color, fg='white' if sum(bytes.fromhex(self.prop_color[1:])) < 380 else 'black', relief='flat', padx=6)
        self.color_button.pack(side='left',padx=4)
        tk.Label(row,text='Геометрия защищена замком связанного контура' if self.has_locked_dependents(obj) else 'Следует за базовой фигурой',
                 bg=c['bg'],fg=c['muted'],font=('Segoe UI',9)).pack(side='left',padx=6)

    def start_existing_link(self):
        if self.selected is None or not self.geometry_editable(self.objects[self.selected]): return
        self.link_target = self.selected
        self.link_notice = None
        self.tool = 'link_contour'
        self.drag = None
        self.render()

    def link_existing_contour(self,event):
        target_index = self.link_target
        if target_index is None or not 0 <= target_index < len(self.objects) or not self.geometry_editable(self.objects[target_index]):
            self.select_tool('cursor')
            return
        source_index = self.contour_source(event.x,event.y,exclude=target_index)
        if source_index is None:
            self.link_notice = 'Выберите границу базовой фигуры.'
        else:
            target, source = self.objects[target_index], self.objects[source_index]
            try:
                if target['type'] != source['type']: raise ValueError()
                tx1,ty1,tx2,ty2 = target['coords']; sx1,sy1,sx2,sy2 = source['coords']
                if not (math.isclose((tx1+tx2)/2,(sx1+sx2)/2,abs_tol=1e-6) and
                        math.isclose((ty1+ty2)/2,(sy1+sy2)/2,abs_tol=1e-6)):
                    raise ValueError()
                distance = (abs(tx2-tx1)-abs(sx2-sx1))/2
                dy = (abs(ty2-ty1)-abs(sy2-sy1))/2
                if abs(distance)<1e-9 or not math.isclose(distance,dy,abs_tol=1e-6):
                    raise ValueError()
                geometry = offset_shape(source,abs(distance)*10,target.get('thickness',2),distance>0)
                if target['type']=='rectangle':
                    if abs((target.get('angle',0)-source.get('angle',0)+180)%360-180)>1e-6: raise ValueError()
                    if any(not math.isclose(a,b,abs_tol=1e-6) for a,b in zip(
                           target.get('radii_cm',[0]*4),geometry.get('radii_cm',[0]*4))): raise ValueError()
                # A source cannot be a descendant of the target.
                lineage = source
                lookup = {o.get('shape_id'):o for o in self.objects if o.get('shape_id')}
                while lineage.get('source_id'):
                    if lineage['source_id']==target.get('shape_id'): raise ValueError()
                    lineage = lookup.get(lineage['source_id'],{})
            except ValueError:
                self.link_notice = 'Фигуры не образуют одинаковый отступ. Выберите другую фигуру или создайте новый контур.'
            else:
                before = self.snapshot()
                if not source.get('shape_id'): source['shape_id'] = uuid.uuid4().hex
                if not target.get('shape_id'): target['shape_id'] = uuid.uuid4().hex
                target.update({'source_id':source['shape_id'],'offset_mm':abs(distance)*10,
                               'offset_outward':distance>0,'direction':'center'})
                self.record_undo(before)
                self.tool='cursor';self.selected=target_index;self.link_target=None
                self.render()
                return
        self.show_properties()

    def property_target_is_current(self, obj, generation):
        if generation != self.prop_generation: return False
        selected = self.objects[self.selected] if self.selected is not None else None
        return selected is obj and (obj is None or self.layer_editable(obj))

    def live_direction_changed(self, obj, generation):
        if not self.property_target_is_current(obj, generation): return
        direction = {'Внутрь': 'inside', 'Наружу': 'outside',
                     'По центру': 'center'}.get(self.prop_direction.get())
        if direction:
            before = self.snapshot() if obj is not None else None
            self.style['direction'] = direction
            if obj is not None:
                obj['direction'] = direction
                self.record_undo(before)
                self.draw_canvas()

    def change_circle_measure(self, obj, generation):
        if not self.property_target_is_current(obj, generation): return
        measure = self.circle_measure.get()
        previous = self._circle_measure_previous
        self._circle_measure_previous = measure
        if previous == measure: return
        try:
            if obj is not None:
                diameter = abs(obj['coords'][2]-obj['coords'][0])
            else:
                value = float(self.prop_diameter.get().strip().replace(',', '.'))
                if not math.isfinite(value) or value <= 0: return
                diameter = value*2 if previous == 'Радиус' else value
        except ValueError:
            return
        self._switching_measure = True
        try:
            self.prop_diameter.set(f'{diameter/2 if measure == "Радиус" else diameter:.12g}')
        finally:
            self._switching_measure = False

    def live_property_changed(self, key, var, field, original_fg, obj, generation, base_radii):
        if not self.property_target_is_current(obj, generation): return
        if obj is not None and key in ('width','height','diameter','angle') and not self.geometry_editable(obj): return
        text = var.get().strip().replace(',', '.')
        if not text and key in ('width', 'height', 'diameter'):
            field.configure(fg=original_fg)
            return
        try:
            value = float(text)
            if not math.isfinite(value):
                raise ValueError()
            if key == 'angle':
                if abs(value) > 1000000: raise ValueError()
                value %= 360
            elif not 0 < value <= 100000:
                raise ValueError()
        except ValueError:
            if text: field.configure(fg='#c24141')
            else: field.configure(fg=original_fg)
            return
        field.configure(fg=original_fg)
        if self._switching_measure: return
        before = self.snapshot() if obj is not None else None
        if key in ('thickness', 'angle'):
            self.style[key] = value
            if obj is not None:
                obj[key] = value
        elif obj is not None:
            if obj.get('template') in TEMPLATES:
                return
            x1, y1, x2, y2 = obj['coords']
            if key == 'diameter':
                if self.circle_measure.get() == 'Радиус':
                    value *= 2
                x2 = x1 + math.copysign(value, x2-x1 or 1)
                y2 = y1 + math.copysign(value, y2-y1 or 1)
            elif key == 'width':
                x2 = x1 + math.copysign(value, x2-x1 or 1)
            elif key == 'height':
                y2 = y1 + math.copysign(value, y2-y1 or 1)
            obj['coords'] = [x1, y1, x2, y2]
            if obj['type'] == 'rectangle' and base_radii:
                # Restore valid radii when an intermediate typed width briefly shrinks the figure.
                obj['radii_cm'] = fit_corner_radii(base_radii, abs(x2-x1), abs(y2-y1))
        if obj is not None:
            self.record_undo(before, group=(generation, key))
            self.draw_canvas()

    def choose_color(self):
        generation = self.prop_generation
        obj = self.objects[self.selected] if self.selected is not None else None
        if not self.property_target_is_current(obj, generation): return
        color = colorchooser.askcolor(color=self.prop_color, parent=self.root, title='Цвет контура RGB')[1]
        if color and self.property_target_is_current(obj, generation):
            before = self.snapshot() if obj is not None else None
            self.prop_color = color
            self.style['color'] = color
            self.color_button.configure(bg=color, fg='white' if sum(bytes.fromhex(color[1:])) < 380 else 'black')
            if obj is not None:
                obj['color'] = color
                self.record_undo(before)
                self.draw_canvas()

    def property_values(self):
        def number(var, optional=False):
            text = var.get().strip().replace(',', '.')
            if optional and not text: return None
            value = float(text)
            if not math.isfinite(value) or not 0 < value <= 100000: raise ValueError()
            return value
        angle = float(self.prop_angle.get().strip().replace(',', '.'))
        if not math.isfinite(angle) or abs(angle) > 1000000: raise ValueError()
        result = {'color': self.prop_color, 'thickness': number(self.prop_thickness), 'direction': {'Внутрь': 'inside', 'Наружу': 'outside', 'По центру': 'center'}[self.prop_direction.get()], 'angle': angle % 360}
        for key, var in [('width', self.prop_width), ('height', self.prop_height), ('diameter', self.prop_diameter)]:
            if var is not None: result[key] = number(var, True)
        if self.prop_diameter is not None and result.get('diameter') is not None and self.circle_measure.get() == 'Радиус':
            result['diameter'] *= 2
        return result

    def mouse_wheel(self, event):
        ox, oy, scale = self.canvas_geometry()
        model_x, model_y = (event.x-ox)/scale, (event.y-oy)/scale
        direction = 1 if getattr(event, 'num', None) == 4 or getattr(event, 'delta', 0) > 0 else -1
        new_scale = max(0.001, min(PIXELS_PER_CM * 20, scale * (1.2 if direction > 0 else 1/1.2)))
        width, height = self.dimensions
        cw, ch = self.area.winfo_width(), self.area.winfo_height()
        self.zoom = new_scale
        self.pan = [event.x-model_x*new_scale-(cw-width*new_scale)/2,
                    event.y-model_y*new_scale-(ch-height*new_scale)/2]
        self.draw_canvas()

    def to_model(self, x, y):
        ox, oy, scale = self.canvas_geometry()
        return (x-ox)/scale, (y-oy)/scale

    @staticmethod
    def rotate_point(x, y, cx, cy, angle):
        radians = math.radians(angle)
        dx, dy = x-cx, y-cy
        return (cx + dx*math.cos(radians) - dy*math.sin(radians),
                cy + dx*math.sin(radians) + dy*math.cos(radians))

    def rectangle_corners(self, obj, ox, oy, scale):
        x1, y1, x2, y2 = obj['coords']
        left, right = sorted((ox+x1*scale, ox+x2*scale))
        top, bottom = sorted((oy+y1*scale, oy+y2*scale))
        cx, cy = (left+right)/2, (top+bottom)/2
        return [self.rotate_point(x, y, cx, cy, obj.get('angle', 0))
                for x, y in ((left, top), (right, top), (right, bottom), (left, bottom))]

    def shape_handles(self, obj, ox, oy, scale):
        if obj.get('template') in TEMPLATES or obj.get('source_id'):
            return []
        if obj['type'] == 'rectangle':
            return self.rectangle_corners(obj, ox, oy, scale)
        if obj['type'] == 'line':
            x1, y1, x2, y2 = obj['coords']
            x1, y1, x2, y2 = ox+x1*scale, oy+y1*scale, ox+x2*scale, oy+y2*scale
            cx, cy = (x1+x2)/2, (y1+y2)/2
            angle = obj.get('angle', 0)
            return [self.rotate_point(x1, y1, cx, cy, angle),
                    self.rotate_point(x2, y2, cx, cy, angle)]
        return []

    def resize_handle(self, event, x, y):
        if self.selected is None or not 0 <= self.selected < len(self.objects):
            return False
        obj = self.objects[self.selected]
        if not self.shape_visible(obj) or not self.geometry_editable(obj): return False
        ox, oy, scale = self.canvas_geometry()
        handles = self.shape_handles(obj, ox, oy, scale)
        if not handles:
            return False
        candidates = [(math.hypot(event.x-hx, event.y-hy), i) for i,(hx,hy) in enumerate(handles)]
        distance, i = min(candidates)
        if distance > 9:
            return False
        points = self.shape_handles(obj, 0, 0, 1)
        anchor_i = (i+2)%4 if obj['type'] == 'rectangle' else 1-i
        self.drag = {'mode': 'resize', 'start': (x,y), 'handle': i,
                     'anchor': points[anchor_i], 'angle': obj.get('angle',0),
                     'grab_offset': (points[i][0]-x, points[i][1]-y),
                     'radii': list(obj.get('radii_cm', [0]*4))}
        return True

    def resize_drag(self, x, y):
        obj = self.objects[self.selected]
        if obj.get('template') in TEMPLATES or obj.get('source_id') or not self.geometry_editable(obj):
            return
        drag = self.drag
        ax, ay = drag['anchor']
        gx, gy = drag['grab_offset']
        tx, ty = x+gx, y+gy
        angle = drag['angle']
        if obj['type'] == 'rectangle':
            lx, ly = self.rotate_point(tx, ty, ax, ay, -angle)
            sx, sy = ((-1,-1),(1,-1),(1,1),(-1,1))[drag['handle']]
            dx, dy = sx*max(0.001, (lx-ax)*sx), sy*max(0.001, (ly-ay)*sy)
            tx, ty = self.rotate_point(ax+dx, ay+dy, ax, ay, angle)
            cx, cy = (ax+tx)/2, (ay+ty)/2
            w, h = abs(dx), abs(dy)
            obj['coords'] = [cx-w/2, cy-h/2, cx+w/2, cy+h/2]
            obj['radii_cm'] = fit_corner_radii(drag['radii'], w, h)
            # Update numeric fields without re-applying geometry during the drag.
            self._switching_measure = True
            try:
                if self.prop_width is not None: self.prop_width.set(f'{w:.12g}')
                if self.prop_height is not None: self.prop_height.set(f'{h:.12g}')
            finally:
                self._switching_measure = False
        elif obj['type'] == 'line':
            if math.hypot(tx-ax,ty-ay) < 0.000001:
                return
            cx, cy = (ax+tx)/2, (ay+ty)/2
            fixed = self.rotate_point(ax,ay,cx,cy,-angle)
            moving = self.rotate_point(tx,ty,cx,cy,-angle)
            obj['coords'] = [*moving,*fixed] if drag['handle']==0 else [*fixed,*moving]

    def hit_corner(self, x, y):
        ox, oy, scale = self.canvas_geometry()
        best, distance = None, 10.0
        for index in range(len(self.objects)-1, -1, -1):
            obj = self.objects[index]
            if obj['type'] != 'rectangle' or obj.get('template') in TEMPLATES or obj.get('source_id') or not self.shape_visible(obj) or not self.geometry_editable(obj):
                continue
            for corner, (px, py) in enumerate(self.rectangle_corners(obj, ox, oy, scale)):
                d = math.hypot(x-px, y-py)
                if d < distance:
                    best, distance = (index, corner), d
        return best

    def fillet_corner(self, event):
        before = self.snapshot()
        hit = self.hit_corner(event.x, event.y)
        if hit is None:
            self.fillet_notice = 'Выберите угол незаблокированного прямоугольника'
        else:
            index, corner = hit
            obj = self.objects[index]
            self.selected = index
            x1, y1, x2, y2 = obj['coords']
            width, height = abs(x2-x1), abs(y2-y1)
            radii = fit_corner_radii(obj.get('radii_cm', [0]*4), width, height)
            # Clicking a rounded corner always restores the original sharp corner.
            if radii[corner] > 0:
                radii[corner] = 0.0
                obj['radii_cm'] = radii
                self.fillet_notice = 'Скругление убрано'
            else:
                try:
                    radius = float(self.fillet_radius.get().strip().replace(',', '.'))
                    if not math.isfinite(radius) or radius < 0:
                        raise ValueError()
                except ValueError:
                    self.fillet_notice = 'Введите неотрицательный радиус в сантиметрах'
                else:
                    horizontal = corner ^ 1
                    vertical = 3-corner
                    maximum = max(0.0, min(width-radii[horizontal], height-radii[vertical]))
                    if radius > maximum + 1e-9:
                        self.fillet_notice = f'Радиус слишком большой. Максимум: {maximum:.6g} см'
                    else:
                        radii[corner] = min(radius, maximum)
                        if radius > 0:
                            obj['radii_cm'] = radii
                        self.fillet_notice = (f'Скругление: {radius:g} см' if radius else
                                              'Угол уже острый')
        self.record_undo(before)
        self.fillet_status.configure(text=self.fillet_notice)
        self.draw_canvas()

    def boundary_distance(self, obj, x, y, ox, oy, scale):
        x1, y1, x2, y2 = obj['coords']
        left, right = sorted((ox+x1*scale, ox+x2*scale))
        top, bottom = sorted((oy+y1*scale, oy+y2*scale))
        cx, cy = (left+right)/2, (top+bottom)/2
        if obj['type'] == 'circle':
            # Circle outline is independent of its rotation.
            rx, ry = (right-left)/2, (bottom-top)/2
            if rx <= 0 or ry <= 0:
                return math.inf
            dx, dy = x-cx, y-cy
            norm = math.hypot(dx/rx, dy/ry)
            return math.hypot(dx-dx/norm, dy-dy/norm) if norm else min(rx, ry)
        px, py = self.rotate_point(x, y, cx, cy, -obj.get('angle', 0))
        radii = [r*scale for r in obj.get('radii_cm', [0]*4)]
        path = rounded_rectangle_path(left, top, right, bottom, radii)
        return min(segment_distance(px, py, a, b)
                   for a,b in zip(path, path[1:]+path[:1]))

    def contour_source(self, x, y, exclude=None):
        # Prefer precisely clicked boundaries over the interiors of overlapping shapes.
        ox, oy, scale = self.canvas_geometry()
        best, best_distance = None, math.inf
        for index in range(len(self.objects)-1, -1, -1):
            obj = self.objects[index]
            if index == exclude or not self.shape_visible(obj) or obj['type'] not in ('rectangle', 'circle'):
                continue
            distance = self.boundary_distance(obj, x, y, ox, oy, scale)
            tolerance = max(7, obj.get('thickness',2)*scale/(PIXELS_PER_CM)/2 + 3)
            if distance <= tolerance and distance < best_distance:
                best, best_distance = index, distance
        return best if best is not None else self.hit_object(x, y, closed_only=True, exclude=exclude, prefer_outline=False)

    def create_contour(self, event):
        before = self.snapshot()
        source = self.contour_source(event.x, event.y)
        if source is None:
            self.contour_notice = 'Выберите замкнутую фигуру: прямоугольник или круг'
        else:
            try:
                offset = float(self.contour_offset.get().strip().replace(',', '.'))
                thickness = float(self.contour_thickness.get().strip().replace(',', '.'))
            except ValueError:
                self.contour_notice = 'Проверьте числовые значения отступа и толщины'
            else:
                try:
                    contour = offset_shape(self.objects[source], offset, thickness,
                                           self.contour_side.get() == 'Наружу')
                except ValueError as exc:
                    self.contour_notice = str(exc)
                else:
                    base = self.objects[source]
                    if not base.get('shape_id'): base['shape_id'] = uuid.uuid4().hex
                    contour.update({'shape_id': uuid.uuid4().hex, 'source_id': base['shape_id'],
                                    'offset_mm': offset, 'offset_outward': self.contour_side.get() == 'Наружу'})
                    self.selected = self.add_shape(contour)
                    self.contour_notice = f'Контур создан: {offset:g} мм, {self.contour_side.get().lower()}'
        self.record_undo(before)
        self.contour_status.configure(text=self.contour_notice)
        self.draw_canvas()

    def recalculate_contours(self):
        lookup = {obj['shape_id']:obj for obj in self.objects if obj.get('shape_id')}
        resolved = {key for key,obj in lookup.items() if not obj.get('source_id')}
        pending = {key:obj for key,obj in lookup.items() if obj.get('source_id')}
        invalid = set()
        while pending:
            progressed = False
            for key, obj in list(pending.items()):
                parent = obj['source_id']
                if parent not in lookup or parent in invalid:
                    invalid.add(key)
                elif parent in resolved:
                    try:
                        geometry = offset_shape(lookup[parent], obj['offset_mm'],
                                                obj.get('thickness',2),obj['offset_outward'])
                    except (ValueError, KeyError, TypeError):
                        invalid.add(key)
                    else:
                        obj['coords'] = geometry['coords']
                        obj['angle'] = geometry['angle']
                        obj['direction'] = 'center'
                        if obj['type']=='rectangle':
                            obj['radii_cm'] = geometry.get('radii_cm',[0]*4)
                        resolved.add(key)
                else:
                    continue
                pending.pop(key)
                progressed = True
            if not progressed:
                invalid.update(pending)
                break
        self.invalid_contours = invalid

    def update_stats(self):
        if hasattr(self,'stats_warning') and self.stats_warning.winfo_exists():
            if self.invalid_contours:
                self.stats_warning.configure(text=f'Не помещается контуров: {len(self.invalid_contours)}')
                self.stats_warning.pack(side='left', padx=(8, 0))
            else:
                self.stats_warning.pack_forget()
        if self.selected is None or not 0 <= self.selected < len(self.objects) or not self.shape_visible(self.objects[self.selected]):
            self.stats_length.set('—')
            return
        length = contour_length_cm(self.objects[self.selected])
        self.stats_length.set(f'{length*10:.2f} мм'.replace('.', ','))

    def draw_canvas(self):
        self.recalculate_contours()
        self.update_stats()
        self.refresh_layers()
        if not self.dimensions or not hasattr(self, 'area'):
            return
        c = THEMES[self.theme]
        area = self.area
        area.delete('all')
        ox, oy, scale = self.canvas_geometry()
        width, height = self.dimensions
        area.create_rectangle(ox, oy, ox+width*scale, oy+height*scale, fill=c['surface'], outline=c['border'])
        for index, obj in enumerate(self.objects):
            if not self.shape_visible(obj):
                continue
            x1, y1, x2, y2 = obj['coords']
            x1, y1, x2, y2 = ox+x1*scale, oy+y1*scale, ox+x2*scale, oy+y2*scale
            cx, cy = (x1+x2)/2, (y1+y2)/2
            angle = obj.get('angle', 0)
            stroke = max(obj.get('thickness', 2)*scale/(PIXELS_PER_CM), 0.5)
            color = obj.get('color', '#808080')
            selected = index == self.selected
            if obj['type'] == 'line':
                points = [*self.rotate_point(x1, y1, cx, cy, angle), *self.rotate_point(x2, y2, cx, cy, angle)]
                area.create_line(*points, fill=color, width=stroke)
                if selected:
                    # Highlight the nominal centreline without changing the model stroke.
                    area.create_line(*points, fill='#3b82f6', width=2)
            elif obj['type'] == 'circle':
                left, right = sorted((x1, x2)); top, bottom = sorted((y1, y2))
                delta = (stroke/2) * {'inside': 1, 'outside': -1, 'center': 0}.get(obj.get('direction'), 1)
                if delta > 0: delta = min(delta, (right-left)/2, (bottom-top)/2)
                area.create_oval(left+delta, top+delta, right-delta, bottom-delta, outline=color, width=stroke)
                if selected:
                    area.create_oval(left, top, right, bottom, outline='#3b82f6', width=2)
            else:
                left, right = sorted((x1, x2)); top, bottom = sorted((y1, y2))
                delta = (stroke/2) * {'inside': 1, 'outside': -1, 'center': 0}.get(obj.get('direction'), 1)
                if delta > 0: delta = min(delta, (right-left)/2, (bottom-top)/2)
                radii = fit_corner_radii([r*scale for r in obj.get('radii_cm', [0]*4)],
                                         right-left, bottom-top)
                def rectangle_points(inset):
                    offset_radii = [max(0.0, r-inset) if r > 0 else 0 for r in radii]
                    path = rounded_rectangle_path(left+inset, top+inset,
                                                  right-inset, bottom-inset, offset_radii)
                    return [v for x, y in path for v in self.rotate_point(x, y, cx, cy, angle)]
                points = rectangle_points(delta)
                if obj.get('template') in TEMPLATES:
                    # Fill the nominal reference shape, while leaving its stroke centered.
                    area.create_polygon(*rectangle_points(0), fill=color, outline=color,
                                        width=stroke, joinstyle='miter')
                else:
                    area.create_polygon(*points, fill='', outline=color, width=stroke, joinstyle='miter')
                if selected and self.tool != 'fillet':
                    points = rectangle_points(0)
                    area.create_polygon(*points, fill='', outline='#3b82f6', width=2)

        # Overlay handles last so other outlines cannot obscure the clickable points.
        for index, obj in enumerate(self.objects):
            if obj.get('template') in TEMPLATES or obj.get('source_id') or not self.shape_visible(obj) or not self.geometry_editable(obj):
                continue
            if self.tool == 'fillet' and obj['type'] == 'rectangle':
                handles = self.rectangle_corners(obj, ox, oy, scale)
                for (px, py), radius in zip(handles, obj.get('radii_cm', [0]*4)):
                    size = 5
                    area.create_oval(px-size, py-size, px+size, py+size,
                        fill='#3b82f6' if radius > 0 else c['surface'],
                        outline='#3b82f6', width=2)
            elif self.tool == 'cursor' and index == self.selected:
                for px, py in self.shape_handles(obj, ox, oy, scale):
                    size = 5
                    area.create_oval(px-size, py-size, px+size, py+size,
                        fill=c['surface'], outline='#3b82f6', width=2)

    def hit_object(self, x, y, closed_only=False, exclude=None, prefer_outline=True):
        ox, oy, scale = self.canvas_geometry()
        if prefer_outline and any(obj.get('source_id') for obj in self.objects):
            # Nearby connected outlines may be only a few pixels apart. Pick the closest path.
            best, best_distance = None, math.inf
            for index in range(len(self.objects)-1, -1, -1):
                obj = self.objects[index]
                if index == exclude or not self.shape_visible(obj): continue
                if obj['type'] == 'line':
                    if closed_only: continue
                    handles = self.shape_handles(obj,ox,oy,scale)
                    distance = segment_distance(x,y,*handles)
                else:
                    distance = self.boundary_distance(obj,x,y,ox,oy,scale)
                tolerance = max(7,obj.get('thickness',2)*scale/(PIXELS_PER_CM)/2+3)
                if distance <= tolerance and distance < best_distance:
                    best, best_distance = index, distance
            if best is not None: return best
        for index in range(len(self.objects)-1, -1, -1):
            obj = self.objects[index]
            if index == exclude or not self.shape_visible(obj): continue
            if closed_only and obj['type'] == 'line':
                continue
            if obj['type'] in ('rectangle', 'circle') and obj.get('direction') == 'center' and obj.get('template') not in TEMPLATES:
                tolerance = max(7, obj.get('thickness',2)*scale/(PIXELS_PER_CM)/2 + 3)
                if self.boundary_distance(obj, x, y, ox, oy, scale) <= tolerance:
                    # Filled-area hit testing would make an outer contour hide its source.
                    return index
                continue
            x1, y1, x2, y2 = obj['coords']
            x1, y1, x2, y2 = ox+x1*scale, oy+y1*scale, ox+x2*scale, oy+y2*scale
            px, py = self.rotate_point(x, y, (x1+x2)/2, (y1+y2)/2, -obj.get('angle', 0))
            if obj['type'] == 'line':
                dx, dy = x2-x1, y2-y1
                t = max(0, min(1, ((px-x1)*dx+(py-y1)*dy)/(dx*dx+dy*dy))) if dx or dy else 0
                tolerance = max(7, obj.get('thickness', 2)*scale/(PIXELS_PER_CM)/2 + 3)
                hit = math.hypot(px-(x1+t*dx), py-(y1+t*dy)) <= tolerance
            elif obj['type'] == 'rectangle':
                left, right = sorted((x1, x2)); top, bottom = sorted((y1, y2))
                hit = left-6 <= px <= right+6 and top-6 <= py <= bottom+6
                if hit:
                    radii = fit_corner_radii([r*scale for r in obj.get('radii_cm', [0]*4)],
                                             right-left, bottom-top)
                    for (vx, vy, sx, sy), radius in zip(
                            ((left, top, 1, 1), (right, top, -1, 1),
                             (right, bottom, -1, -1), (left, bottom, 1, -1)), radii):
                        if radius > 0 and (px-vx)*sx < radius and (py-vy)*sy < radius:
                            cx, cy = vx+sx*radius, vy+sy*radius
                            hit = math.hypot(px-cx, py-cy) <= radius+6
                            break
            else:
                radius = abs(x2-x1)/2
                hit = math.hypot(px-(x1+x2)/2, py-(y1+y2)/2) <= radius + 7
            if hit: return index
        return None

    def pointer_down(self, event):
        self.finish_drag_history()
        self.area.focus_set()
        if self.tool == 'fillet':
            self.fillet_corner(event)
            return
        if self.tool == 'contour':
            self.create_contour(event)
            return
        if self.tool == 'link_contour':
            self.link_existing_contour(event)
            return
        x, y = self.to_model(event.x, event.y)
        if self.tool == 'template':
            self.place_template(x, y)
            return
        if self.tool == 'cursor':
            before = self.snapshot()
            if self.resize_handle(event, x, y):
                self.drag_snapshot = before
                return
            self.selected = self.hit_object(event.x, event.y)
            if self.selected is not None and not self.objects[self.selected].get('source_id') and self.geometry_editable(self.objects[self.selected]):
                self.drag_snapshot = before
                self.drag = {'mode': 'move', 'start': (x, y), 'coords': self.objects[self.selected]['coords'][:]}
            else:
                self.drag = None
            self.show_properties()
        elif 0 <= x <= self.dimensions[0] and 0 <= y <= self.dimensions[1]:
            try:
                values = self.property_values()
            except ValueError:
                messagebox.showerror('Параметры объекта', 'Проверьте числовые значения параметров.', parent=self.root)
                return
            self.drag_snapshot = self.snapshot()
            self.style = {k: values[k] for k in ('color', 'thickness', 'direction', 'angle')}
            self.selected = self.add_shape(dict({'type': self.tool, 'coords': [x, y, x, y]}, **self.style))
            self.drag = {'mode': 'draw', 'start': (x, y), 'values': values}
        self.draw_canvas()

    def pointer_move(self, event):
        if not self.drag: return
        mode = self.drag['mode']
        if mode == 'pan':
            sx, sy = self.drag['screen']
            self.pan = [self.drag['pan'][0]+event.x-sx, self.drag['pan'][1]+event.y-sy]
        else:
            if self.selected is None or not self.geometry_editable(self.objects[self.selected]): return
            x, y = self.to_model(event.x, event.y)
            sx, sy = self.drag['start']
            if mode == 'resize':
                self.resize_drag(x, y)
            elif mode == 'move':
                original = self.drag['coords']
                self.objects[self.selected]['coords'] = [original[0]+x-sx, original[1]+y-sy, original[2]+x-sx, original[3]+y-sy]
            else:
                x = max(0, min(self.dimensions[0], x))
                y = max(0, min(self.dimensions[1], y))
                if self.tool == 'circle':
                    side = min(abs(x-sx), abs(y-sy))
                    x = sx + math.copysign(side, x-sx)
                    y = sy + math.copysign(side, y-sy)
                self.objects[self.selected]['coords'] = [sx, sy, x, y]
        self.draw_canvas()

    def pointer_up(self, event):
        if self.drag and self.drag['mode'] == 'draw':
            coords = self.objects[self.selected]['coords']
            values = self.drag['values']
            w = values.get('width') or values.get('diameter')
            h = values.get('height') or values.get('diameter')
            if w is not None: coords[2] = coords[0] + math.copysign(w, coords[2]-coords[0] or 1)
            if h is not None: coords[3] = coords[1] + math.copysign(h, coords[3]-coords[1] or 1)
            if math.hypot(coords[2]-coords[0], coords[3]-coords[1]) < 0.000001:
                self.objects.pop(self.selected)
                self.selected = None
        refresh_properties = self.drag and self.drag['mode'] in ('draw', 'resize')
        self.drag = None
        self.finish_drag_history()
        if refresh_properties: self.show_properties()
        self.draw_canvas()

    def delete_selected(self, event=None):
        if event is not None and isinstance(event.widget, (tk.Entry, tk.Text)):
            return
        if self.dimensions and self.tool == 'cursor' and self.selected is not None:
            removed = self.objects[self.selected]
            if not self.geometry_editable(removed): return
            before = self.snapshot()
            ids = {removed.get('shape_id')} if removed.get('shape_id') else set()
            while ids:
                children = {obj['shape_id'] for obj in self.objects if obj.get('source_id') in ids}
                if children.issubset(ids): break
                ids.update(children)
            self.objects = [obj for obj in self.objects if obj is not removed and obj.get('shape_id') not in ids]
            self.selected = None
            self.record_undo(before)
            self.show_properties()
            self.draw_canvas()

    def ask_dimensions(self, initial=None):
        c = THEMES[self.theme]
        dialog = tk.Toplevel(self.root)
        dialog.title('Размер холста')
        dialog.transient(self.root)
        dialog.resizable(False, False)
        dialog.configure(bg=c['surface'])
        dialog.grab_set()
        frame = tk.Frame(dialog, bg=c['surface'], padx=26, pady=22)
        frame.pack()
        tk.Label(frame, text='Размер холста', bg=c['surface'], fg=c['text'], font=('Segoe UI', 15)).grid(row=0, column=0, columnspan=2, sticky='w', pady=(0, 16))
        entries = []
        for row, label in enumerate(('Ширина, см', 'Высота, см'), 1):
            tk.Label(frame, text=label, bg=c['surface'], fg=c['text'], font=('Segoe UI', 10)).grid(row=row, column=0, sticky='w', pady=6, padx=(0, 24))
            entry = tk.Entry(frame, width=16, font=('Segoe UI', 11), relief='solid', bd=1)
            entry.grid(row=row, column=1, pady=6, ipady=4)
            if initial: entry.insert(0, f'{initial[row-1]:g}')
            entries.append(entry)
        result = []
        def accept():
            try:
                values = tuple(float(e.get().strip().replace(',', '.')) for e in entries)
                if any(not (0 < n <= 100000) for n in values): raise ValueError()
            except ValueError:
                messagebox.showerror('Размер холста', 'Введите числа больше 0 и не больше 100 000 см.', parent=dialog)
                return
            result.extend(values)
            dialog.destroy()
        controls = tk.Frame(frame, bg=c['surface'])
        controls.grid(row=3, column=0, columnspan=2, sticky='e', pady=(18, 0))
        self.button(controls, 'Отмена', dialog.destroy).pack(side='left', padx=(0, 8))
        tk.Button(controls, text='Готово', command=accept, bg=c['accent'], fg=c['accent_text'], relief='flat', padx=18, pady=8, font=('Segoe UI', 10), cursor='hand2').pack(side='left')
        dialog.bind('<Return>', lambda e: accept())
        dialog.bind('<Escape>', lambda e: dialog.destroy())
        dialog.update_idletasks()
        x = self.root.winfo_rootx() + (self.root.winfo_width() - dialog.winfo_reqwidth()) // 2
        y = self.root.winfo_rooty() + (self.root.winfo_height() - dialog.winfo_reqheight()) // 2
        dialog.geometry(f'+{max(0, x)}+{max(0, y)}')
        entries[0].focus_set()
        self.root.wait_window(dialog)
        return tuple(result) if result else None

    def new(self):
        dimensions = self.ask_dimensions()
        if dimensions:
            self.reset_history()
            self.dimensions, self.path = dimensions, None
            self.objects, self.selected, self.pan, self.tool = [], None, [0, 0], 'cursor'
            self.invalid_contours.clear()
            self.zoom = None
            self.render()

    def resize(self):
        dimensions = self.ask_dimensions(self.dimensions)
        if dimensions:
            before = self.snapshot()
            self.dimensions = dimensions
            self.record_undo(before)
            self.render()

    def save(self, save_as=False):
        path = self.path
        if save_as or not path:
            path = filedialog.asksaveasfilename(parent=self.root, title='Сохранить файл', initialdir=self.recent_directory(), defaultextension='.lcad', filetypes=[('Файл LeatherCAD', '*.lcad'), ('Все файлы', '*.*')])
        if not path: return
        self.normalize_layers(self.objects)
        self.recalculate_contours()
        try:
            with open(path, 'w', encoding='utf-8') as f: json.dump({'format': 'LeatherCad', 'version': 1, 'width_cm': self.dimensions[0], 'height_cm': self.dimensions[1], 'objects': self.objects}, f, ensure_ascii=False, indent=2)
        except OSError as e:
            messagebox.showerror('Не удалось сохранить файл', str(e), parent=self.root)
            return
        self.path = path
        self.remember_project(path)
        self.render()

    def open_file(self, path=None):
        if path is None:
            path = filedialog.askopenfilename(parent=self.root, title='Открыть файл', initialdir=self.recent_directory(), filetypes=[('Файлы LeatherCAD', '*.lcad *.leathercad'), ('Все файлы', '*.*')])
        if not path: return
        try:
            with open(path, encoding='utf-8') as f: data = json.load(f)
            if data.get('format') != 'LeatherCad' or data.get('version') != 1: raise ValueError('Неподдерживаемый формат файла')
            dimensions = (float(data['width_cm']), float(data['height_cm']))
            if any(not (0 < n <= 100000) for n in dimensions): raise ValueError('Некорректный размер холста')
            objects = data.get('objects', [])
            if not isinstance(objects, list): raise ValueError('Некорректный список объектов')
            validated = []
            shape_ids = set()
            layer_ids = set()
            for obj in objects:
                if not isinstance(obj, dict) or obj.get('type') not in ('rectangle', 'circle', 'line') or not isinstance(obj.get('coords'), list) or len(obj['coords']) != 4:
                    raise ValueError('Некорректный объект')
                coords = [float(v) for v in obj['coords']]
                if not all(math.isfinite(v) and abs(v) <= 1000000 for v in coords): raise ValueError('Некорректные координаты объекта')
                color = obj.get('color', '#808080')
                thickness = float(obj.get('thickness', 2))
                direction = obj.get('direction', 'inside')
                angle = float(obj.get('angle', 0))
                if not math.isfinite(angle): raise ValueError('Некорректный угол поворота')
                if not isinstance(color, str) or len(color) != 7 or color[0] != '#' or any(ch not in '0123456789abcdefABCDEF' for ch in color[1:]) or not math.isfinite(thickness) or not 0 < thickness <= 100000 or direction not in ('inside', 'outside', 'center'):
                    raise ValueError('Некорректные параметры контура')
                item = {'type': obj['type'], 'coords': coords, 'color': color,
                        'thickness': thickness, 'direction': direction, 'angle': angle % 360}
                if obj['type'] == 'rectangle' and 'radii_cm' in obj:
                    radii = obj['radii_cm']
                    if not isinstance(radii, list) or len(radii) != 4:
                        raise ValueError('Некорректные радиусы скругления')
                    radii = [float(r) for r in radii]
                    if any(not math.isfinite(r) or not 0 <= r <= 2000000 for r in radii):
                        raise ValueError('Некорректные радиусы скругления')
                    item['radii_cm'] = fit_corner_radii(radii, abs(coords[2]-coords[0]),
                                                       abs(coords[3]-coords[1]))
                if 'template' in obj:
                    kind = obj['template']
                    if not isinstance(kind, str) or kind not in TEMPLATES or obj['type'] != 'rectangle':
                        raise ValueError('Некорректный шаблон')
                    cx, cy = (coords[0]+coords[2])/2, (coords[1]+coords[3])/2
                    fixed = make_template(kind, cx, cy)
                    fixed.update({'angle': angle % 360, 'color': color,
                                  'thickness': thickness, 'direction': 'center'})
                    item = fixed
                if 'shape_id' in obj:
                    key = obj['shape_id']
                    if not isinstance(key,str) or not key or key in shape_ids:
                        raise ValueError('Некорректный идентификатор фигуры')
                    shape_ids.add(key)
                    item['shape_id'] = key
                if 'source_id' in obj:
                    parent = obj['source_id']
                    offset = float(obj['offset_mm'])
                    outward = obj['offset_outward']
                    if not isinstance(parent,str) or not parent or not item.get('shape_id') or item.get('template') or item['type'] not in ('rectangle','circle') or not math.isfinite(offset) or not 0 < offset <= 1000000 or not isinstance(outward,bool):
                        raise ValueError('Некорректная связь контура')
                    item.update({'source_id':parent,'offset_mm':offset,'offset_outward':outward,'direction':'center'})
                if 'layer_id' in obj:
                    layer_id = obj['layer_id']
                    if type(layer_id) is not int or layer_id <= 0 or layer_id in layer_ids:
                        raise ValueError('Некорректный номер слоя')
                    layer_ids.add(layer_id)
                    item['layer_id'] = layer_id
                for flag in ('layer_hidden', 'layer_locked'):
                    value = obj.get(flag, False)
                    if type(value) is not bool:
                        raise ValueError('Некорректное состояние слоя')
                    item[flag] = value
                validated.append(item)
            self.normalize_layers(validated)
            references = {obj['shape_id']:obj for obj in validated if obj.get('shape_id')}
            for obj in validated:
                if not obj.get('source_id'): continue
                seen = {obj['shape_id']}
                current = obj
                while current.get('source_id'):
                    key = current['source_id']
                    if key in seen or key not in references or references[key]['type'] != current['type']:
                        raise ValueError('Некорректная зависимость контура')
                    seen.add(key)
                    current = references[key]

        except (OSError, ValueError, TypeError, KeyError, AttributeError) as e:
            messagebox.showerror('Не удалось открыть файл', str(e), parent=self.root)
            return
        self.reset_history()
        self.dimensions, self.path = dimensions, path
        self.remember_project(path)
        self.objects, self.selected, self.pan, self.tool = validated, None, [0, 0], 'cursor'
        self.zoom = None
        self.recalculate_contours()
        self.render()

def configure_windows_app_id():
    # Keep taskbar grouping tied to LeatherCAD instead of pythonw.exe.
    if os.name == 'nt':
        import ctypes
        set_id = ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID
        set_id.argtypes = [ctypes.c_wchar_p]
        set_id.restype = ctypes.c_long
        return set_id('White29.LeatherCAD') == 0
    return False


if __name__ == '__main__':
    configure_windows_app_id()
    root = tk.Tk()
    App(root)
    root.mainloop()
