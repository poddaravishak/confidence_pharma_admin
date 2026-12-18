"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

/* shadcn/ui Select (Radix), themed with the admin brand tokens. */

const Select = SelectPrimitive.Root;
const SelectGroup = SelectPrimitive.Group;
const SelectValue = SelectPrimitive.Value;

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      "flex h-9 w-full items-center justify-between gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm text-apptext-primary shadow-sm",
      "focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/20",
      "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500",
      "data-[placeholder]:text-slate-400 [&>span]:line-clamp-1 [&>span]:min-w-0",
      className
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}
  >
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}
  >
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName;

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", onEscapeKeyDown, ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      className={cn(
        "relative z-[100] max-h-[min(var(--radix-select-content-available-height),20rem)] min-w-[8rem] origin-[var(--radix-select-content-transform-origin)] overflow-y-auto overflow-x-hidden rounded-lg border border-slate-200 bg-white text-apptext-primary shadow-lg",
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        position === "popper" &&
          "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
        className
      )}
      position={position}
      onEscapeKeyDown={(e) => {
        // Close only the dropdown, not a surrounding modal that listens for Escape.
        e.stopPropagation();
        onEscapeKeyDown?.(e);
      }}
      {...props}
    >
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          "p-1",
          position === "popper" &&
            "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]"
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectLabel = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn("px-2 py-1.5 text-xs font-semibold text-apptext-secondary", className)}
    {...props}
  />
));
SelectLabel.displayName = SelectPrimitive.Label.displayName;

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      "relative flex w-full cursor-default select-none items-center rounded-md py-1.5 pl-2 pr-8 text-sm outline-none",
      "focus:bg-brand-light/60 focus:text-brand-primary data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      className
    )}
    {...props}
  >
    <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-4 w-4 text-brand-primary" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

const SelectSeparator = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator ref={ref} className={cn("-mx-1 my-1 h-px bg-slate-100", className)} {...props} />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

/* ------------------------------------------------------------------ */
/* FormSelect: the admin's drop-in select, built on the shadcn Select. */
/* Give it `options`, or plain <option>/<optgroup> children as with a  */
/* native select. `onValueChange(v)` and `onChange(e)` (e.target.value) */
/* both work. Radix forbids "" as an item value, so "" maps to a       */
/* sentinel internally.                                                */
/* ------------------------------------------------------------------ */

const EMPTY = "__empty__";

export type SelectOption = { value: string; label: React.ReactNode; disabled?: boolean };
type ParsedGroup = { label?: React.ReactNode; options: SelectOption[] };

export type SelectChangeEvent = { target: { value: string }; currentTarget: { value: string } };

function textOf(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

type OptionProps = { value?: string | number; children?: React.ReactNode; disabled?: boolean; label?: React.ReactNode };

function toOption(props: OptionProps): SelectOption {
  return { value: String(props.value ?? textOf(props.children)), label: props.children, disabled: props.disabled };
}

function parseChildren(children: React.ReactNode): ParsedGroup[] {
  const groups: ParsedGroup[] = [];
  let loose: ParsedGroup | null = null;
  const walk = (nodes: React.ReactNode) => {
    React.Children.forEach(nodes, (child) => {
      if (!React.isValidElement(child)) return;
      const props = child.props as OptionProps;
      if (child.type === React.Fragment) {
        walk(props.children);
        return;
      }
      if (child.type === "optgroup") {
        loose = null;
        const g: ParsedGroup = { label: props.label, options: [] };
        groups.push(g);
        React.Children.forEach(props.children, (o) => {
          if (React.isValidElement(o)) g.options.push(toOption(o.props as OptionProps));
        });
        return;
      }
      if (child.type === "option") {
        if (!loose) {
          loose = { options: [] };
          groups.push(loose);
        }
        loose.options.push(toOption(props));
      }
    });
  };
  walk(children);
  return groups;
}

type FormSelectProps = {
  value: string | number | undefined;
  onValueChange?: (value: string) => void;
  /** Native-style handler, kept so existing code can read e.target.value. */
  onChange?: (e: SelectChangeEvent) => void;
  options?: Array<SelectOption | string>;
  children?: React.ReactNode;
  /** Shown when value is "" and no option has value "". */
  placeholder?: string;
  id?: string;
  name?: string;
  title?: string;
  className?: string;
  contentClassName?: string;
  disabled?: boolean;
  required?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

function FormSelect({
  value,
  onValueChange,
  onChange,
  options,
  children,
  placeholder,
  id,
  name,
  className,
  contentClassName,
  disabled,
  required,
  ...rest
}: FormSelectProps) {
  const groups: ParsedGroup[] = options
    ? [{ options: options.map((o) => (typeof o === "string" ? { value: o, label: o } : o)) }]
    : parseChildren(children);
  const emptyOption = groups.flatMap((g) => g.options).find((o) => o.value === "");
  const current = value == null ? "" : String(value);
  const toInner = (v: string) => (v === "" ? EMPTY : v);
  const inner = current === "" ? (emptyOption ? EMPTY : "") : current;

  const handle = (v: string) => {
    const out = v === EMPTY ? "" : v;
    onValueChange?.(out);
    onChange?.({ target: { value: out }, currentTarget: { value: out } });
  };

  const renderItem = (o: SelectOption) => (
    <SelectItem
      key={toInner(o.value)}
      value={toInner(o.value)}
      disabled={o.disabled}
      className={o.value === "" ? "text-apptext-secondary" : undefined}
    >
      {o.label}
    </SelectItem>
  );

  return (
    <Select value={inner} onValueChange={handle} disabled={disabled} required={required} name={name}>
      <SelectTrigger id={id} className={className} {...rest}>
        <SelectValue placeholder={placeholder ?? (emptyOption ? textOf(emptyOption.label) : "Select…")} />
      </SelectTrigger>
      <SelectContent className={contentClassName}>
        {groups.map((g, i) =>
          g.label != null ? (
            <SelectGroup key={`g${i}`}>
              {i > 0 && <SelectSeparator />}
              <SelectLabel>{g.label}</SelectLabel>
              {g.options.map(renderItem)}
            </SelectGroup>
          ) : (
            <React.Fragment key={`g${i}`}>{g.options.map(renderItem)}</React.Fragment>
          )
        )}
      </SelectContent>
    </Select>
  );
}

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
  FormSelect,
};
