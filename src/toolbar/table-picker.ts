const size = 6;

export class TablePicker {
  readonly element: HTMLElement;
  private readonly cells: HTMLButtonElement[] = [];
  private readonly sizeLabel: HTMLElement;
  private row = 0;
  private column = 0;

  constructor(
    private readonly document: Document,
    private readonly select: (rows: number, columns: number) => void,
    private readonly back: () => void,
  ) {
    const element = this.element = document.createElement("div");
    element.className = "feishu-table-picker";
    element.hidden = true;
    element.setAttribute("aria-label", "选择表格大小");

    const grid = document.createElement("div");
    grid.className = "feishu-table-grid";
    element.append(grid);

    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "feishu-table-cell";
        cell.setAttribute("aria-label", this.label(row, column));
        cell.addEventListener("pointerenter", () => this.highlight(row, column));
        cell.addEventListener("focus", () => this.highlight(row, column));
        cell.addEventListener("click", () => this.select(row + 1, column + 1));
        this.cells.push(cell);
        grid.append(cell);
      }
    }

    this.sizeLabel = document.createElement("div");
    this.sizeLabel.className = "feishu-table-size";
    this.sizeLabel.setAttribute("aria-live", "polite");
    element.append(this.sizeLabel);
    this.highlight(0, 0);
  }

  private label(row: number, column: number): string {
    return `${row + 1} × ${column + 1} 表格`;
  }

  private highlight(row: number, column: number): void {
    this.row = row;
    this.column = column;
    this.cells.forEach((cell, index) => {
      cell.classList.toggle("is-in-range", Math.floor(index / size) <= row && index % size <= column);
      cell.tabIndex = index === row * size + column ? 0 : -1;
    });
    this.sizeLabel.textContent = this.label(row, column);
  }

  focus(): void {
    this.cells[this.row * size + this.column].focus({ preventScroll: true });
  }

  handleKey(event: KeyboardEvent): boolean {
    let row = this.row;
    let column = this.column;
    switch (event.key) {
      case "ArrowUp": row--; break;
      case "ArrowDown": row++; break;
      case "ArrowRight": column++; break;
      case "ArrowLeft":
        if (column === 0) {
          this.back();
          return true;
        }
        column--;
        break;
      default: return false;
    }
    this.highlight(Math.max(0, Math.min(size - 1, row)), Math.max(0, Math.min(size - 1, column)));
    this.focus();
    return true;
  }

  place(menu: DOMRect, trigger: DOMRect): void {
    const { clientWidth: width, clientHeight: height } = this.document.documentElement;
    const rect = this.element.getBoundingClientRect();
    const gap = 5;
    const edge = 8;
    const right = menu.right + gap;
    const left = menu.left - gap - rect.width;
    const side = right + rect.width <= width - edge || width - menu.right >= menu.left ? right : left;
    const canFitBeside = right + rect.width <= width - edge || left >= edge;
    const below = menu.bottom + gap;
    const above = menu.top - rect.height - gap;
    const x = canFitBeside ? side : menu.left;
    const y = canFitBeside ? trigger.top : (below + rect.height <= height - edge ? below : above);
    this.element.style.left = `${Math.max(edge, Math.min(x, width - rect.width - edge))}px`;
    this.element.style.top = `${Math.max(edge, Math.min(y, height - rect.height - edge))}px`;
  }
}
