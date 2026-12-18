import { setIcon } from "obsidian";
import type { ToolbarAction } from "./actions";
import { TablePicker } from "./table-picker";
import { basic, common, searchCommands, type Item } from "./commands";

const columns = 6;
let recent: ToolbarAction[] = [];

export interface MenuAnchor {
  left: number;
  top: number;
  bottom: number;
}

export class ToolbarMenu {
  private readonly root: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly picker: TablePicker;
  private readonly buttons: HTMLButtonElement[] = [];
  private activeIndex = 0;
  private tableIndex = -1;
  private gridSize = 0;
  private readonly search: HTMLInputElement;
  private anchor?: MenuAnchor;

  constructor(
    private readonly document: Document,
    private readonly trigger: HTMLButtonElement | null,
    private readonly onChoose: (action: ToolbarAction, table?: { rows: number; columns: number }) => void,
    private readonly dismiss: (eraseSlash?: boolean) => void,
  ) {
    this.root = document.createElement("div");
    this.root.className = "feishu-toolbar";
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", "插入块");

    this.panel = document.createElement("div");
    this.panel.className = "feishu-toolbar-panel";
    this.search = document.createElement("input");
    this.search.type = "text";
    this.search.placeholder = "搜索命令，如 h2、表格、rw";
    this.search.setAttribute("aria-label", "搜索命令");
    this.search.className = "feishu-command-search";
    this.search.addEventListener("input", () => this.render());
    this.panel.append(this.search);
    this.root.append(this.panel);

    this.picker = new TablePicker(document, (rows, columns) => this.choose("table", { rows, columns }), () => {
      this.hideTable();
      this.highlight(this.tableIndex, true);
    });
    this.root.append(this.picker.element);
    this.render();

    this.panel.addEventListener("scroll", () => this.positionTable(), { passive: true });
    this.root.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("pointerdown", this.onOutside, true);
    document.body.append(this.root);
    trigger?.setAttribute("aria-expanded", "true");
  }

  private choose(action: ToolbarAction, table?: { rows: number; columns: number }): void {
    recent = [action, ...recent.filter(a => a !== action)].slice(0, 5);
    this.onChoose(action, table);
  }

  private render(): void {
    this.hideTable();
    this.panel.querySelectorAll(".feishu-toolbar-section").forEach(el => el.remove());
    this.buttons.length = 0;
    this.tableIndex = -1;
    this.panel.scrollTop = 0;
    const query = this.search.value.trim();
    this.gridSize = query ? 0 : basic.length;
    if (query) {
      const items = searchCommands(query, recent);
      this.panel.append(this.section(items.length ? "搜索结果" : "未找到匹配命令", items, false));
    } else {
      this.panel.append(this.section("基础", basic, true), this.section("常用", common, false));
    }
    this.highlight(0, false);
    if (this.anchor) this.place(this.anchor, Boolean(this.trigger));
  }

  focus(): void {
    this.highlight(0, true);
  }

  place(anchor: MenuAnchor, preferLeft: boolean): void {
    this.anchor = anchor;
    const edge = 8;
    const gap = 6;
    const { clientWidth: width, clientHeight: height } = this.document.documentElement;
    const rect = this.panel.getBoundingClientRect();
    const left = anchor.left - rect.width - gap;
    const beside = preferLeft && left >= edge;
    const below = anchor.bottom + gap;
    const above = anchor.top - rect.height - gap;
    const x = beside ? left : anchor.left;
    const y = beside ? anchor.top : (below + rect.height <= height - edge ? below : above);

    this.panel.style.left = `${Math.max(edge, Math.min(x, width - rect.width - edge))}px`;
    this.panel.style.top = `${Math.max(edge, Math.min(y, height - rect.height - edge))}px`;
    this.positionTable();
  }

  destroy(): void {
    this.document.removeEventListener("pointerdown", this.onOutside, true);
    this.trigger?.setAttribute("aria-expanded", "false");
    this.root.remove();
  }

  private section(label: string, items: Item[], grid: boolean): HTMLElement {
    const document = this.document;
    const section = document.createElement("div");
    section.className = "feishu-toolbar-section";
    const title = document.createElement("div");
    title.className = "feishu-toolbar-label";
    title.textContent = label;
    const group = document.createElement("div");
    group.className = grid ? "feishu-toolbar-grid" : "feishu-toolbar-list";
    section.append(title, group);

    for (const item of items) {
      const index = this.buttons.length;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "feishu-toolbar-item";
      button.tabIndex = -1;
      button.setAttribute("aria-label", item.label);
      if (grid) button.title = item.label;

      const icon = document.createElement("span");
      icon.className = "feishu-toolbar-icon";
      icon.setAttribute("aria-hidden", "true");
      if (/^H\d$/.test(item.icon)) icon.textContent = item.icon;
      else setIcon(icon, item.icon);
      button.append(icon);

      if (!grid) {
        const text = document.createElement("span");
        text.textContent = item.label;
        button.append(text);
      }
      if (item.action === "table") {
        this.tableIndex = index;
        button.setAttribute("aria-haspopup", "true");
        button.setAttribute("aria-expanded", "false");
        const arrow = document.createElement("span");
        arrow.className = "feishu-toolbar-arrow";
        arrow.setAttribute("aria-hidden", "true");
        setIcon(arrow, "chevron-right");
        button.append(arrow);
      }

      button.addEventListener("pointerenter", () => {
        this.highlight(index, false);
        if (item.action === "table") this.showTable(false);
        else this.hideTable();
      });
      button.addEventListener("click", () => {
        if (item.action === "table") this.showTable(true);
        else this.choose(item.action);
      });

      this.buttons.push(button);
      group.append(button);
    }
    return section;
  }

  private highlight(index: number, focus: boolean): void {
    this.activeIndex = index;
    this.buttons.forEach((button, position) => {
      button.tabIndex = position === index ? 0 : -1;
      button.classList.toggle("is-active", position === index);
    });
    if (focus) {
      this.search.focus({ preventScroll: true });
      this.buttons[index].scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  private showTable(focus: boolean): void {
    this.highlight(this.tableIndex, false);
    this.picker.element.hidden = false;
    this.buttons[this.tableIndex].setAttribute("aria-expanded", "true");
    this.positionTable();
    if (focus) this.picker.focus();
  }

  private hideTable(): void {
    this.picker.element.hidden = true;
    this.buttons[this.tableIndex]?.setAttribute("aria-expanded", "false");
  }

  private positionTable(): void {
    if (!this.picker.element.hidden) {
      this.picker.place(this.panel.getBoundingClientRect(), this.buttons[this.tableIndex].getBoundingClientRect());
    }
  }

  private onOutside = (event: PointerEvent): void => {
    const targets = event.composedPath();
    if (targets.includes(this.root) || (this.trigger && targets.includes(this.trigger))) return;
    this.dismiss();
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing || event.keyCode === 229) return;
    const { key } = event;
    if (key === "Backspace" && !this.search.value && !this.trigger && event.target === this.search) {
      event.preventDefault();
      event.stopPropagation();
      this.dismiss(true);
      return;
    }
    if (key === "Escape" || key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      this.dismiss();
      return;
    }

    if (this.picker.element.contains(this.document.activeElement)) {
      if (this.picker.handleKey(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (!this.buttons.length) {
      if (key === "Enter") event.preventDefault();
      return;
    }
    if (this.search.value && (key === "ArrowLeft" || key === "ArrowRight")) return;
    const index = this.activeIndex;
    let next = index;
    const inGrid = index < this.gridSize;
    switch (key) {
      case "ArrowLeft":
        if (inGrid && index % columns > 0) next--;
        else if (!this.picker.element.hidden) this.hideTable();
        break;
      case "ArrowRight":
        if (inGrid && index % columns < columns - 1) next++;
        else if (index === this.tableIndex) this.showTable(true);
        break;
      case "ArrowUp":
        if (index >= columns && index <= this.gridSize) next = index === this.gridSize ? this.gridSize - columns : index - columns;
        else if (index > this.gridSize) next--;
        break;
      case "ArrowDown":
        if (inGrid && index < columns) next += columns;
        else if (index < this.gridSize) next = this.gridSize;
        else next = Math.min(this.buttons.length - 1, index + 1);
        break;
      case "Enter":
        event.preventDefault();
        event.stopPropagation();
        this.buttons[index].click();
        return;
      default:
        return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (next !== index) {
      this.hideTable();
      this.highlight(next, true);
    }
  };
}
