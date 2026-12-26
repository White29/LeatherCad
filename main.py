import json
import math
import os
import tkinter as tk
from tkinter import filedialog, messagebox, colorchooser

APP_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.abspath(os.environ.get('LEATHERCAD_DATA_DIR', APP_DIR))
PREFS = os.path.join(DATA_DIR, 'settings.json')
RECENTS = os.path.join(DATA_DIR, 'recent_projects.json')
THEMES = {
    'light': {'bg':'#f6f6f4', 'surface':'#ffffff', 'text':'#222321', 'muted':'#777a75', 'border':'#dedfda', 'accent':'#292b28', 'accent_text':'#ffffff'},
    'dark': {'bg':'#1c1d1b', 'surface':'#292b28', 'text':'#eeeeea', 'muted':'#a2a59e', 'border':'#41443e', 'accent':'#eeeeea', 'accent_text':'#20211f'},
}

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


class App:
    def __init__(self, root):
        self.root = root
        root.title('LeatherCad')
        root.geometry('1100x720')
        self.fullscreen = True
        self.restore_fullscreen = False
        root.attributes('-fullscreen', True)
        root.bind('<F11>', self.toggle_fullscreen)
        root.bind('<Map>', self.on_window_map, add='+')
        root.minsize(600, 400)
        try: root.iconbitmap(os.path.join(APP_DIR, 'LeatherCad.ico'))
        except tk.TclError: pass
        self.theme = 'light'
        try:
            with open(PREFS, encoding='utf-8') as f: self.theme = json.load(f).get('theme', 'light')
        except (OSError, ValueError, AttributeError): pass
        if self.theme not in THEMES: self.theme = 'light'
        self.recent_projects = []
        try:
            with open(RECENTS, encoding='utf-8') as f: recent = json.load(f)
            if isinstance(recent, list): self.recent_projects = [p for p in recent if isinstance(p, str) and p]
        except (OSError, ValueError): pass
        self.dimensions = None
        self.path = None
        self.objects = []
        self.tool = 'cursor'
        self.fillet_radius = tk.StringVar(master=root, value='0.5')
        self.fillet_notice = None
        self.selected = None
        self.pan = [0, 0]
        self.zoom = None
        self.drag = None
        self.style = {'color': '#808080', 'thickness': 2.0, 'direction': 'inside'}
        self.root.bind('<Delete>', self.delete_selected)
        self.render()
        self.update_titlebar()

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
        c = THEMES[self.theme]
        for child in self.root.winfo_children(): child.destroy()
        self.root.configure(bg=c['bg'])
        if self.fullscreen:
            title = tk.Frame(self.root, bg=c['bg'], height=36)
            title.pack(fill='x')
            tk.Label(title, text='LeatherCad', bg=c['bg'], fg=c['text'], font=('Segoe UI', 9)).pack(side='left', padx=16)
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
            tk.Label(center, text='LeatherCad', bg=c['bg'], fg=c['text'], font=('Segoe UI', 24)).pack(pady=(0, 30))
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
            tk.Label(bar, text=f'{width:g} × {height:g} см', bg=c['bg'], fg=c['muted'], font=('Segoe UI', 9)).pack(side='right', padx=12)
            workspace = tk.Frame(self.root, bg=c['bg'])
            workspace.pack(fill='both', expand=True, padx=(18, 24), pady=(8, 24))
            toolbar = tk.Frame(workspace, bg=c['bg'])
            toolbar.pack(side='left', fill='y', padx=(0, 8))
            for name, label in [('cursor', '↖'), ('rectangle', '□'), ('circle', '○'), ('line', '╱'), ('fillet', '╭')]:
                button = self.button(toolbar, label, lambda n=name: self.select_tool(n), width=3)
                if self.tool == name:
                    button.configure(bg=c['border'])
                button.pack(fill='x', pady=2)
            tk.Frame(workspace, bg=c['border'], width=1).pack(side='left', fill='y', padx=(0, 12))
            content = tk.Frame(workspace, bg=c['bg'])
            content.pack(side='left', fill='both', expand=True)
            self.properties = tk.Frame(content, bg=c['bg'])
            self.properties.pack(side='top', fill='x')
            self.area = tk.Canvas(content, bg=c['bg'], highlightthickness=0, cursor='arrow' if self.tool == 'cursor' else 'crosshair')
            self.area.pack(side='top', fill='both', expand=True)
            self.show_properties()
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
        self.root.title('LeatherCad' + ((' — ' + os.path.basename(self.path)) if self.path else ''))

    def select_tool(self, tool):
        self.tool = tool
        self.selected = None
        self.drag = None
        self.fillet_notice = None
        self.render()

    def canvas_geometry(self):
        width, height = self.dimensions
        cw, ch = self.area.winfo_width(), self.area.winfo_height()
        fit = min(max(cw-48, 1)/width, max(ch-48, 1)/height, 200/2.54)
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
        for child in self.properties.winfo_children(): child.destroy()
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
        kind = obj['type'] if obj else (self.tool if self.tool != 'cursor' else None)
        if not kind: return
        c = THEMES[self.theme]
        row = tk.Frame(self.properties, bg=c['bg'])
        row.pack(fill='x', pady=(0, 7))
        def label(text):
            tk.Label(row, text=text, bg=c['bg'], fg=c['text'], font=('Segoe UI', 9)).pack(side='left', padx=(6, 3))
        def entry(default, width=6):
            v = tk.StringVar(value=default)
            tk.Entry(row, textvariable=v, width=width, font=('Segoe UI', 9)).pack(side='left')
            return v
        coords = obj['coords'] if obj else None
        self.prop_width = self.prop_height = self.prop_diameter = None
        if kind == 'rectangle':
            label('Ширина, см')
            self.prop_width = entry(f'{abs(coords[2]-coords[0]):g}' if coords else '')
            label('Высота, см')
            self.prop_height = entry(f'{abs(coords[3]-coords[1]):g}' if coords else '')
        elif kind == 'circle':
            self.circle_measure = tk.StringVar(value='Диаметр')
            tk.OptionMenu(row, self.circle_measure, 'Диаметр', 'Радиус').pack(side='left')
            label('см')
            self.prop_diameter = entry(f'{abs(coords[2]-coords[0]):g}' if coords else '')
        label('Контур, px')
        self.prop_thickness = entry(f"{(obj or self.style).get('thickness', 2):g}", 4)
        self.prop_direction = tk.StringVar(value='Внутрь' if (obj or self.style).get('direction', 'inside') == 'inside' else 'Наружу')
        if kind != 'line':
            direction = tk.OptionMenu(row, self.prop_direction, 'Внутрь', 'Наружу')
            direction.configure(width=7, font=('Segoe UI', 9), relief='flat', bg=c['bg'], fg=c['text'], highlightthickness=0)
            direction.pack(side='left', padx=4)
        row = tk.Frame(self.properties, bg=c['bg'])
        row.pack(fill='x', pady=(0, 7))
        label('Поворот, °')
        self.prop_angle = entry(f"{(obj or self.style).get('angle', 0):g}", 7)
        self.prop_color = (obj or self.style).get('color', '#808080')
        self.color_button = tk.Button(row, text='Цвет RGB', command=self.choose_color, bg=self.prop_color, fg='white' if sum(bytes.fromhex(self.prop_color[1:])) < 380 else 'black', relief='flat', padx=6)
        self.color_button.pack(side='left', padx=4)
        self.button(row, 'Применить', self.apply_properties).pack(side='left', padx=3)

    def choose_color(self):
        color = colorchooser.askcolor(color=self.prop_color, parent=self.root, title='Цвет контура RGB')[1]
        if color:
            self.prop_color = color
            self.color_button.configure(bg=color, fg='white' if sum(bytes.fromhex(color[1:])) < 380 else 'black')

    def property_values(self):
        def number(var, optional=False):
            text = var.get().strip().replace(',', '.')
            if optional and not text: return None
            value = float(text)
            if not math.isfinite(value) or not 0 < value <= 100000: raise ValueError()
            return value
        angle = float(self.prop_angle.get().strip().replace(',', '.'))
        if not math.isfinite(angle) or abs(angle) > 1000000: raise ValueError()
        result = {'color': self.prop_color, 'thickness': number(self.prop_thickness), 'direction': 'inside' if self.prop_direction.get() == 'Внутрь' else 'outside', 'angle': angle % 360}
        for key, var in [('width', self.prop_width), ('height', self.prop_height), ('diameter', self.prop_diameter)]:
            if var is not None: result[key] = number(var, True)
        if self.prop_diameter is not None and result.get('diameter') is not None and self.circle_measure.get() == 'Радиус':
            result['diameter'] *= 2
        return result

    def apply_properties(self):
        try: values = self.property_values()
        except ValueError:
            messagebox.showerror('Параметры объекта', 'Проверьте числовые значения параметров.', parent=self.root)
            return False
        self.style = {k: values[k] for k in ('color', 'thickness', 'direction', 'angle')}
        if self.selected is not None:
            obj = self.objects[self.selected]
            obj.update(self.style)
            x1, y1, x2, y2 = obj['coords']
            width = values.get('width') or values.get('diameter')
            height = values.get('height') or values.get('diameter')
            if width is not None: x2 = x1 + math.copysign(width, x2-x1 or 1)
            if height is not None: y2 = y1 + math.copysign(height, y2-y1 or 1)
            obj['coords'] = [x1, y1, x2, y2]
            if obj['type'] == 'rectangle' and 'radii_cm' in obj:
                obj['radii_cm'] = fit_corner_radii(obj['radii_cm'], abs(x2-x1), abs(y2-y1))
            self.draw_canvas()
        return True

    def mouse_wheel(self, event):
        ox, oy, scale = self.canvas_geometry()
        model_x, model_y = (event.x-ox)/scale, (event.y-oy)/scale
        direction = 1 if getattr(event, 'num', None) == 4 or getattr(event, 'delta', 0) > 0 else -1
        new_scale = max(0.001, min(200/2.54 * 20, scale * (1.2 if direction > 0 else 1/1.2)))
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

    def hit_corner(self, x, y):
        ox, oy, scale = self.canvas_geometry()
        best, distance = None, 10.0
        for index in range(len(self.objects)-1, -1, -1):
            obj = self.objects[index]
            if obj['type'] != 'rectangle':
                continue
            for corner, (px, py) in enumerate(self.rectangle_corners(obj, ox, oy, scale)):
                d = math.hypot(x-px, y-py)
                if d < distance:
                    best, distance = (index, corner), d
        return best

    def fillet_corner(self, event):
        hit = self.hit_corner(event.x, event.y)
        if hit is None:
            self.fillet_notice = 'Выберите точку угла прямоугольника'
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
                        obj['radii_cm'] = radii
                        self.fillet_notice = (f'Скругление: {radius:g} см' if radius else
                                              'Угол уже острый')
        self.fillet_status.configure(text=self.fillet_notice)
        self.draw_canvas()

    def draw_canvas(self):
        if not self.dimensions or not hasattr(self, 'area'):
            return
        c = THEMES[self.theme]
        area = self.area
        area.delete('all')
        ox, oy, scale = self.canvas_geometry()
        width, height = self.dimensions
        area.create_rectangle(ox, oy, ox+width*scale, oy+height*scale, fill=c['surface'], outline=c['border'])
        for index, obj in enumerate(self.objects):
            x1, y1, x2, y2 = obj['coords']
            x1, y1, x2, y2 = ox+x1*scale, oy+y1*scale, ox+x2*scale, oy+y2*scale
            cx, cy = (x1+x2)/2, (y1+y2)/2
            angle = obj.get('angle', 0)
            stroke = max(obj.get('thickness', 2)*scale/(200/2.54), 0.5)
            color = obj.get('color', '#808080')
            selected = index == self.selected
            if obj['type'] == 'line':
                points = [*self.rotate_point(x1, y1, cx, cy, angle), *self.rotate_point(x2, y2, cx, cy, angle)]
                area.create_line(*points, fill=color, width=stroke)
                if selected:
                    # Draw the selection around the stroke, leaving its color intact.
                    ax, ay, bx, by = points
                    dx, dy = bx-ax, by-ay
                    length = math.hypot(dx, dy)
                    if length:
                        nx, ny = -dy/length, dx/length
                        offset = stroke/2 + 2
                        for side in (-1, 1):
                            area.create_line(ax+side*nx*offset, ay+side*ny*offset,
                                             bx+side*nx*offset, by+side*ny*offset,
                                             fill='#3b82f6', width=1, dash=(4, 4))
            elif obj['type'] == 'circle':
                left, right = sorted((x1, x2)); top, bottom = sorted((y1, y2))
                delta = (stroke/2) * (1 if obj.get('direction', 'inside') == 'inside' else -1)
                if delta > 0: delta = min(delta, (right-left)/2, (bottom-top)/2)
                area.create_oval(left+delta, top+delta, right-delta, bottom-delta, outline=color, width=stroke)
                if selected:
                    area.create_oval(left, top, right, bottom, outline='#3b82f6', dash=(4, 4), width=1)
            else:
                left, right = sorted((x1, x2)); top, bottom = sorted((y1, y2))
                delta = (stroke/2) * (1 if obj.get('direction', 'inside') == 'inside' else -1)
                if delta > 0: delta = min(delta, (right-left)/2, (bottom-top)/2)
                radii = fit_corner_radii([r*scale for r in obj.get('radii_cm', [0]*4)],
                                         right-left, bottom-top)
                def rectangle_points(inset):
                    offset_radii = [max(0.0, r-inset) if r > 0 else 0 for r in radii]
                    path = rounded_rectangle_path(left+inset, top+inset,
                                                  right-inset, bottom-inset, offset_radii)
                    return [v for x, y in path for v in self.rotate_point(x, y, cx, cy, angle)]
                points = rectangle_points(delta)
                area.create_polygon(*points, fill='', outline=color, width=stroke, joinstyle='miter')
                if selected and self.tool != 'fillet':
                    points = rectangle_points(0)
                    area.create_polygon(*points, fill='', outline='#3b82f6', dash=(4, 4), width=1)

        # Overlay handles last so other outlines cannot obscure the clickable points.
        for index, obj in enumerate(self.objects):
            if obj['type'] != 'rectangle' or not (self.tool == 'fillet' or
                    (self.tool == 'cursor' and index == self.selected)):
                continue
            for (px, py), radius in zip(self.rectangle_corners(obj, ox, oy, scale),
                                        obj.get('radii_cm', [0]*4)):
                size = 5 if self.tool == 'fillet' else 3
                area.create_oval(px-size, py-size, px+size, py+size,
                    fill='#3b82f6' if radius > 0 else c['surface'],
                    outline='#3b82f6', width=2 if self.tool == 'fillet' else 1)

    def hit_object(self, x, y):
        ox, oy, scale = self.canvas_geometry()
        for index in range(len(self.objects)-1, -1, -1):
            obj = self.objects[index]
            x1, y1, x2, y2 = obj['coords']
            x1, y1, x2, y2 = ox+x1*scale, oy+y1*scale, ox+x2*scale, oy+y2*scale
            px, py = self.rotate_point(x, y, (x1+x2)/2, (y1+y2)/2, -obj.get('angle', 0))
            if obj['type'] == 'line':
                dx, dy = x2-x1, y2-y1
                t = max(0, min(1, ((px-x1)*dx+(py-y1)*dy)/(dx*dx+dy*dy))) if dx or dy else 0
                tolerance = max(7, obj.get('thickness', 2)*scale/(200/2.54)/2 + 3)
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
        self.area.focus_set()
        if self.tool == 'fillet':
            self.fillet_corner(event)
            return
        x, y = self.to_model(event.x, event.y)
        if self.tool == 'cursor':
            self.selected = self.hit_object(event.x, event.y)
            if self.selected is not None:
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
            self.style = {k: values[k] for k in ('color', 'thickness', 'direction', 'angle')}
            self.objects.append(dict({'type': self.tool, 'coords': [x, y, x, y]}, **self.style))
            self.selected = len(self.objects)-1
            self.drag = {'mode': 'draw', 'start': (x, y), 'values': values}
        self.draw_canvas()

    def pointer_move(self, event):
        if not self.drag: return
        mode = self.drag['mode']
        if mode == 'pan':
            sx, sy = self.drag['screen']
            self.pan = [self.drag['pan'][0]+event.x-sx, self.drag['pan'][1]+event.y-sy]
        else:
            x, y = self.to_model(event.x, event.y)
            sx, sy = self.drag['start']
            if mode == 'move':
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
        was_draw = self.drag and self.drag['mode'] == 'draw'
        self.drag = None
        if was_draw: self.show_properties()
        self.draw_canvas()

    def delete_selected(self, event=None):
        if event is not None and isinstance(event.widget, (tk.Entry, tk.Text)):
            return
        if self.dimensions and self.tool == 'cursor' and self.selected is not None:
            self.objects.pop(self.selected)
            self.selected = None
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
            self.dimensions, self.path = dimensions, None
            self.objects, self.selected, self.pan, self.tool = [], None, [0, 0], 'cursor'
            self.zoom = None
            self.render()

    def resize(self):
        dimensions = self.ask_dimensions(self.dimensions)
        if dimensions:
            self.dimensions = dimensions
            self.render()

    def save(self, save_as=False):
        path = self.path
        if save_as or not path:
            path = filedialog.asksaveasfilename(parent=self.root, title='Сохранить файл', initialdir=self.recent_directory(), defaultextension='.lcad', filetypes=[('Файл LeatherCad', '*.lcad'), ('Все файлы', '*.*')])
        if not path: return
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
            path = filedialog.askopenfilename(parent=self.root, title='Открыть файл', initialdir=self.recent_directory(), filetypes=[('Файлы LeatherCad', '*.lcad *.leathercad'), ('Все файлы', '*.*')])
        if not path: return
        try:
            with open(path, encoding='utf-8') as f: data = json.load(f)
            if data.get('format') != 'LeatherCad' or data.get('version') != 1: raise ValueError('Неподдерживаемый формат файла')
            dimensions = (float(data['width_cm']), float(data['height_cm']))
            if any(not (0 < n <= 100000) for n in dimensions): raise ValueError('Некорректный размер холста')
            objects = data.get('objects', [])
            if not isinstance(objects, list): raise ValueError('Некорректный список объектов')
            validated = []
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
                if not isinstance(color, str) or len(color) != 7 or color[0] != '#' or any(ch not in '0123456789abcdefABCDEF' for ch in color[1:]) or not math.isfinite(thickness) or not 0 < thickness <= 100000 or direction not in ('inside', 'outside'):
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
                validated.append(item)
        except (OSError, ValueError, TypeError, KeyError, AttributeError) as e:
            messagebox.showerror('Не удалось открыть файл', str(e), parent=self.root)
            return
        self.dimensions, self.path = dimensions, path
        self.remember_project(path)
        self.objects, self.selected, self.pan, self.tool = validated, None, [0, 0], 'cursor'
        self.zoom = None
        self.render()

if __name__ == '__main__':
    root = tk.Tk()
    App(root)
    root.mainloop()
