// The sliding inverted ink chip shared by every chip group on the dashboard.
export function placeIndicator(group: HTMLElement, animate: boolean): void {
  const active = group.querySelector<HTMLElement>('[aria-checked="true"]');
  const indicator = group.querySelector<HTMLElement>(".indicator")!;
  if (!active || !active.offsetWidth) return; // hidden groups have no size yet
  indicator.classList.toggle("no-anim", !animate);
  indicator.style.width = `${active.offsetWidth}px`;
  indicator.style.height = `${active.offsetHeight}px`;
  indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
}
