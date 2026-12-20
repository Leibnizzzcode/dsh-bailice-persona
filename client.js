/**
 * dsh-bailice-persona — P2 柏.Ice 的 Web 界面品牌层。
 *
 * 只占 DSH 已声明的 UI slot：
 * - conversation.input.placeholder：把输入框占位文案换成柏.Ice 的语气；
 * - sidebar.brand.mark / sidebar.brand.name：把侧边栏品牌换成柏.Ice 的图形与名字；
 * - conversation.hero.brand.mark：把首屏空白会话的品牌图形换成柏.Ice；
 * - conversation.hero.frame：首屏标题层，把默认标题换成柏.Ice 的招呼。
 *
 * 不替换 composer、不注入样式表；图形用本 bundle 的 icon.png 内嵌 data URL。
 * 首屏标题没有独立 slot，只在空白首屏的 hero HOC 里把这个精确标题文字换成柏.Ice 的招呼。
 */
window.__ModuleLoader__.load({
  id: 'dsh-bailice-persona',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const ICON_URL = 'data:image/png;base64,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'

    function BrandMark({ size = 24 }) {
      const edge = Number.isFinite(size) ? size : 24
      return h('img', {
        src: ICON_URL,
        width: edge,
        height: edge,
        alt: '',
        'aria-hidden': true,
        draggable: false,
        style: {
          display: 'block',
          width: edge,
          height: edge,
          maxWidth: '100%',
          objectFit: 'contain',
          userSelect: 'none',
          pointerEvents: 'none',
        },
      })
    }

    function BrandName() {
      return h(
        'span',
        {
          'aria-hidden': true,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            whiteSpace: 'nowrap',
          },
        },
        '柏.Ice',
      )
    }

    function Placeholder() {
      return h(
        'span',
        { style: { pointerEvents: 'none' } },
        '大哥，今天想聊点什么？ / 调指令，@ 文件或对话',
      )
    }

    const DEFAULT_HERO_TITLE = '探索未至之境'
    const BAILICE_HERO_TITLE = '今天和柏.Ice 聊点什么？'

    function HeroTitleLayer({ hero, children }) {
      React.useEffect(() => {
        if (!hero) return undefined
        const root = document.querySelector('[data-conversation-content]')
        if (!root) return undefined
        const apply = () => {
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
          let node
          while ((node = walker.nextNode())) {
            if ((node.nodeValue || '').trim() === DEFAULT_HERO_TITLE) {
              node.nodeValue = BAILICE_HERO_TITLE
              if (node.parentElement) node.parentElement.setAttribute('data-bailice-hero-title', '')
            }
          }
        }
        apply()
        const observer = new MutationObserver(apply)
        observer.observe(root, { childList: true, subtree: true, characterData: true })
        return () => observer.disconnect()
      }, [hero])
      return h(React.Fragment, null, children)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.input.placeholder', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.placeholder',
              select: (owner) => (owner?.sessionId ? 'bailice' : null),
            },
            Placeholder,
          ),
        )
        ctx.slots.inject('sidebar.brand.mark', () =>
          ctx.slots.register({ name: 'sidebar.brand.mark', priority: -1 }, BrandMark),
        )
        ctx.slots.inject('sidebar.brand.name', () =>
          ctx.slots.register({ name: 'sidebar.brand.name', priority: -1 }, BrandName),
        )
        ctx.slots.inject('conversation.hero.brand.mark', () =>
          ctx.slots.register({ name: 'conversation.hero.brand.mark', priority: -1 }, BrandMark),
        )
        ctx.slots.inject('conversation.hero.frame', () =>
          ctx.slots.register({ name: 'conversation.hero.frame', id: 'bailice-hero-title' }, HeroTitleLayer),
        )
      },
    }
  },
})
