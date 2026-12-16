# Component guide

Pick a component by **the situation**. Every row names the component, its
file, and when *not* to use it. If nothing here fits, see "No component fits"
at the end.

## Actions

| Situation | Use | Not when |
|---|---|---|
| The one thing the view asks for | `<Primary button>` | There's already one in this view |
| Another important action next to it | `<Secondary button>` | |
| Cancel, dismiss, "Not now" | `<Text button>` | |
| Inline link in a sentence | `<Link>` | It triggers an action (use a button) |
| Same action repeated down a list | `<Icon button>` with a label for screen readers | The action is unclear without text |

## Choosing

| Situation | Use | Not when |
|---|---|---|
| On or off, takes effect at once | `<Switch>` | It needs a Save button (use a checkbox) |
| Agree to something, or pick several from a short list | `<Checkbox>` | |
| Pick one of 2–5, all visible | `<Segmented control>` or `<Radio group>` | More than 5 options |
| Pick one of many | `<Select / Dropdown>` | 5 or fewer (show them) |
| Pick one from a long list with search | `<Search select>` | |
| Pick several tags or answers | `<Chip>` | |
| Switch between views of the same page | `<Tabs>` | They're different pages (use navigation) |

## Entering text

| Situation | Use |
|---|---|
| One line | `<Input>` with a visible label |
| Several lines | `<Textarea>` |
| Search | `<Search bar>` |

## Showing content

| Situation | Use | Not when |
|---|---|---|
| A group of related content that needs a boundary | `<Card>` | Spacing alone would group it. Never a card in a card |
| Many similar items to scan | A list or table | Items differ a lot (cards) |
| A status on an item | `<Badge / Pill>` | It's decoration |
| Nothing to show yet | `<Empty state>`, with a next step | |
| Loading something with a known shape | `<Skeleton>` | |
| Loading with no shape yet | `<Spinner / Loading mark>` | |

## Feedback and overlays

| Situation | Use | Not when |
|---|---|---|
| Confirm an action happened | `<Toast>` | The user must act on it |
| A message about this section that stays | `<Inline notice>` | |
| Focused task or confirmation that blocks the page | `<Modal>` | It's long content (use a page) |
| Extra info on hover or focus | `<Tooltip>` | The info is needed to use the control |
| A short list of actions | `<Dropdown menu>` | |

## No component fits

1. Compose existing components.
2. Add a variant to the closest one.
3. Only then make a new component: from tokens, with every state (hover,
   focus-visible, active, disabled, loading, empty, error). Add it to the
   library and a row here. Ask the user first.
