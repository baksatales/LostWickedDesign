import { lazy, useCallback, useContext, useEffect, useMemo, useRef, useState, type AnchorHTMLAttributes, type CSSProperties, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from 'react';
import { corporateCopy } from './corporate-copy';
import { HomePage, GiftingStudioPage, TheGiftingEditPage, JournalPage, JournalStoryPage, DilSeDuniyaTakPage, KalaSamagamPage, BuzzLabPage, BuzzLabClassPage, AboutPage, FaqsPage, ContactPage, TrackOrderPage, ShippingPage, ReturnsPage, TermsPage, PrivacyPage, CookiesPage, DisclaimerPage, MoodPage } from './stub-pages';
import { Link, useLocation, useSearch } from 'wouter';
import { type SupabaseClient, type User } from '@supabase/supabase-js';
import { sharedSupabase } from '@/demo/live-api';
import { ArrowRight, BookOpen, Check, Heart, Home, ListOrdered, LogOut, Menu, Minus, Package, Plus, Search, ShoppingBag, User as UserIcon, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetWorkspaceQueryKey, getGetOperationsQueryKey,
  setAuthTokenGetter, useApplyToSell, useCreateBrief, useFindGifts, useGetCatalog,
  useGetRuntime, useGetWorkspace, useGetSite, useGetOperations,
  useSaveBuyerProfile,
} from '@workspace/api-client-react';
import type { Catalog, GiftMatch, Maker, Product, Runtime, Workspace, SiteDocument, BuyerProfileInput } from '@workspace/api-client-react';
import { starterDocument } from './starter-document';
import { SiteDocumentContext, useSitePage, PageArtwork, Seo, imageUrl, money, errText } from './storefront-shared';
import { RouteContent } from '../components/route-content';
import { commerceDestination, editorialKey, trackEvent } from '../lib/analytics';
import { resetAccountQueries } from '../lib/account-query-cache';
import '../baksa.css';
import '../editorial-refinements.css';
import '../storefront-density.css';
import '../baksa-visual-design.css';
import './role-shells.css';

const base = import.meta.env.BASE_URL;
const safeSiteHref=(value:string)=>/^\/(?!\/)[a-zA-Z0-9/_?=&%#.,~-]*$/.test(value)||/^https:\/\/[a-zA-Z0-9.-]+(?::443)?(?:\/[^\s<>\\]*)?$/.test(value);
const siteHref=(value:string)=>safeSiteHref(value)?value:'/';
function DocLink({href,...props}:{href:string}&AnchorHTMLAttributes<HTMLAnchorElement>){const safe=siteHref(href);return /^https:\/\//i.test(safe)?<a href={safe} target="_blank" rel="noopener noreferrer" {...props}/>:<Link href={safe} {...props}/>;}
const SiteStudio = lazy(() => import('./SiteStudio'));
const MakerArea = lazy(() => import('./MakerArea'));
const AdminArea = lazy(() => import('./AdminArea'));
type CartItem = { productId: string; quantity: number };
type SellValues = { brand:string;contactName:string;phone:string;craft:string;city:string;state:string;gstRegistered:boolean;gstin:string;link:string };
function readList<T>(key: string, validate: (value: unknown) => value is T, fallback: T[]): T[] {
  try { const value = JSON.parse(localStorage.getItem(key) || 'null'); return Array.isArray(value) ? value.filter(validate) : fallback; } catch { return fallback; }
}
const validCart = (v: unknown): v is CartItem => !!v && typeof v === 'object' && typeof (v as CartItem).productId === 'string' && Number.isInteger((v as CartItem).quantity) && (v as CartItem).quantity > 0;
const validString = (v: unknown): v is string => typeof v === 'string';
function Frame({ children, bagCount, savedCount, onBag, document:siteDoc, user, workspace, bare }: { children: ReactNode; bagCount: number; savedCount: number; onBag: () => void; document:SiteDocument; user:User|null; workspace:Workspace|undefined; bare?: boolean }) {
  const [menu, setMenu] = useState(false);
  const [currentPath]=useLocation();
  const signInHref=validReturnPath(currentPath)?`/sign-in?returnTo=${encodeURIComponent(currentPath)}`:'/sign-in';
  const theme=siteDoc.theme;
  const themeStyle={'--bk-paper':theme.background,'--bk-cream':theme.surface,'--bk-maroon':theme.primary,'--bk-crimson':theme.primary,'--bk-teal':theme.secondary,'--bk-gold':theme.accent,'--bk-ink':theme.ink,'--bk-muted':theme.muted,'--bk-line':theme.primary+'30','--bk-display':theme.headingFont==='georgia'?'Georgia,serif':theme.headingFont==='cormorant'?'Cormorant Garamond,Georgia,serif':"'Bodoni Moda',Georgia,serif",'--bk-body':theme.bodyFont==='garamond'?"'Bodoni Moda',Georgia,serif":theme.bodyFont==='system'?'system-ui,sans-serif':theme.bodyFont==='georgia'?'Georgia,serif':"'Jost',Georgia,serif",'--bk-radius':`${theme.radius}px`,'--bk-space':theme.spacing==='compact'?'48px':theme.spacing==='generous'?'94px':'72px' } as CSSProperties;
  return <SiteDocumentContext.Provider value={siteDoc}><div className={`baksa ${theme.motion?'bk-motion':'bk-still'} ${theme.ornament?'bk-ornament':''}`} style={themeStyle}>
    {!bare && <div className="bk-notice">{siteDoc.brand.announcement}</div>}
    {!bare && <header className="bk-header"><div className="bk-header-main">
      <Link href="/" className="bk-logo"><img src={imageUrl(siteDoc.brand.mark)} alt="" /><span className="bk-wordmark">{siteDoc.brand.name}<small>{siteDoc.brand.tagline}</small></span></Link>
      <nav className="bk-nav" aria-label="Main navigation">
        <DocLink href="/home">Home</DocLink>
        <span className="dd"><DocLink href="/shop">The Baksa Edit<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" style={{marginLeft:6,verticalAlign:'1px'}}><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.2"/></svg></DocLink><div className="ddp ddp2"><div><p className="ddh">Shop</p><DocLink href="/shop" className="ddl">Shop all</DocLink><DocLink href="/shop?sort=new" className="ddl">New arrivals</DocLink><DocLink href="/shop?sort=best" className="ddl">Best sellers</DocLink></div><div><p className="ddh">Shop by mood</p><DocLink href="/shop?mood=explorer" className="ddl">The Explorer</DocLink><DocLink href="/shop?mood=heart-giver" className="ddl">The Heart-Giver</DocLink><DocLink href="/shop?mood=showstopper" className="ddl">The Showstopper</DocLink><DocLink href="/shop?mood=soul-soother" className="ddl">The Soul Soother</DocLink><DocLink href="/shop?mood=thoughtful-planner" className="ddl">The Thoughtful Planner</DocLink></div></div></span>
        <span className="dd"><DocLink href="/gifting-studio">Gifting Studio<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" style={{marginLeft:6,verticalAlign:'1px'}}><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.2"/></svg></DocLink><div className="ddp"><p className="ddh">Gifting Studio</p><DocLink href="/gifting-studio" className="ddl">Gifting Studio</DocLink><DocLink href="/the-gifting-edit" className="ddl">The Gifting Edit: for teams and bulk</DocLink><DocLink href="/gifting-studio#keepsake" className="ddl">Keepsake boxes</DocLink></div></span>
        <DocLink href="/makers">Meet the Makers</DocLink>
        <span className="dd"><a href="#">Our World<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" style={{marginLeft:6,verticalAlign:'1px'}}><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.2"/></svg></a><div className="ddp"><p className="ddh">Our World</p><DocLink href="/journal" className="ddl">The Journal</DocLink><DocLink href="/dil-se-duniya-tak" className="ddl">Dil Se Duniya Tak</DocLink><DocLink href="/kala-samagam" className="ddl">Kala Sam&#257;gam</DocLink><DocLink href="/buzz-lab" className="ddl">The Buzz Lab</DocLink><DocLink href="/about" className="ddl">About us</DocLink></div></span>
      </nav>
      <div className="bk-actions">
        <Link className="bk-iconbtn" href="/wishlist" aria-label={`Wishlist, ${savedCount} saved`}><Heart size={19}/>{savedCount > 0 && <span className="bk-count">{savedCount}</span>}</Link>
        <button className="bk-iconbtn" onClick={onBag} aria-label={`Open bag, ${bagCount} items`}><ShoppingBag size={19}/>{bagCount > 0 && <span className="bk-count">{bagCount}</span>}</button>
        {user ? <Link href="/account" className="bk-iconbtn" aria-label="Your account" style={{display:'flex',alignItems:'center',gap:6,padding:'4px 10px',borderRadius:999,fontSize:13,fontWeight:600}}><span style={{fontSize:16,lineHeight:1,fontFamily:'monospace',color:'var(--bk-gold)'}}>{workspace?.buyerProfile?.avatarUrl&&workspace.buyerProfile.avatarUrl.length<=2?workspace.buyerProfile.avatarUrl:'◈'}</span><span className="bk-hide-mobile">{workspace?.buyerProfile?.fullName?workspace.buyerProfile.fullName.split(' ')[0]:'Account'}</span></Link> : <Link href={signInHref} className="bk-textlink" style={{fontSize:13,fontWeight:600,whiteSpace:'nowrap'}}>Sign in</Link>}
        <button className="bk-iconbtn bk-mobile-menu" onClick={() => setMenu(!menu)} aria-label={menu ? 'Close menu' : 'Open menu'}>{menu ? <X size={20}/> : <Menu size={20}/>}</button>
      </div>
    </div>{menu && <nav className="bk-mobile-panel">
      <DocLink href="/home" className="bk-mplink">Home</DocLink>
      <details className="bk-mpdd"><summary className="bk-mplink bk-mpsum">The Baksa Edit<span className="bk-mpchev">+</span></summary><div className="bk-mpitems"><DocLink href="/shop" className="bk-mpitem">Shop all</DocLink><DocLink href="/shop?sort=new" className="bk-mpitem">New arrivals</DocLink><DocLink href="/shop?sort=best" className="bk-mpitem">Best sellers</DocLink><DocLink href="/shop?mood=explorer" className="bk-mpitem">The Explorer</DocLink><DocLink href="/shop?mood=heart-giver" className="bk-mpitem">The Heart-Giver</DocLink><DocLink href="/shop?mood=showstopper" className="bk-mpitem">The Showstopper</DocLink><DocLink href="/shop?mood=soul-soother" className="bk-mpitem">The Soul Soother</DocLink><DocLink href="/shop?mood=thoughtful-planner" className="bk-mpitem">The Thoughtful Planner</DocLink></div></details>
      <details className="bk-mpdd"><summary className="bk-mplink bk-mpsum">Gifting Studio<span className="bk-mpchev">+</span></summary><div className="bk-mpitems"><DocLink href="/gifting-studio" className="bk-mpitem">Gifting Studio</DocLink><DocLink href="/the-gifting-edit" className="bk-mpitem">The Gifting Edit</DocLink><DocLink href="/gifting-studio#keepsake" className="bk-mpitem">Keepsake boxes</DocLink></div></details>
      <DocLink href="/makers" className="bk-mplink">Meet the Makers</DocLink>
      <details className="bk-mpdd"><summary className="bk-mplink bk-mpsum">Our World<span className="bk-mpchev">+</span></summary><div className="bk-mpitems"><DocLink href="/journal" className="bk-mpitem">The Journal</DocLink><DocLink href="/dil-se-duniya-tak" className="bk-mpitem">Dil Se Duniya Tak</DocLink><DocLink href="/kala-samagam" className="bk-mpitem">Kala Sam&#257;gam</DocLink><DocLink href="/buzz-lab" className="bk-mpitem">The Buzz Lab</DocLink><DocLink href="/about" className="bk-mpitem">About us</DocLink></div></details>
      <div className="bk-mpfoot"><DocLink href="/account">Account</DocLink><DocLink href="/track">Track an order</DocLink><a href="https://wa.me/917869845102" target="_blank" rel="noopener noreferrer">WhatsApp us</a></div>
    </nav>}</header>}
    {children}
    {!bare && <footer className="bk-footer">
      <div className="bk-footbrand">
        <p className="bk-footname">BAKSA TALES</p>
        <p lang="hi" className="bk-footdevanagari">दिल से दुनिया तक</p>
        <p className="bk-foottagline"><em>Dil Se Duniya Tak.</em></p>
        <p className="bk-footline">Beautiful things. Remarkable makers. Stories worth sharing.</p>
        <p className="bk-footsub">A curated world of handmade discoveries, thoughtful gifting and independent Indian makers.</p>
      </div>
      <div className="bk-footgrid">
        <div><p className="bk-foothead">Shop</p><div className="bk-footlinks"><DocLink href="/shop" className="bk-fl">The Baksa Edit</DocLink><DocLink href="/shop?sort=new" className="bk-fl">New arrivals</DocLink><DocLink href="/shop?sort=best" className="bk-fl">Best sellers</DocLink><DocLink href="/shop#moods" className="bk-fl">Shop by mood</DocLink><DocLink href="/account#acc-wishlist" className="bk-fl">Wishlist</DocLink></div></div>
        <div><p className="bk-foothead">Gifting</p><div className="bk-footlinks"><DocLink href="/gifting-studio" className="bk-fl">Gifting Studio</DocLink><DocLink href="/the-gifting-edit" className="bk-fl">The Gifting Edit</DocLink><DocLink href="/gifting-studio#keepsake" className="bk-fl">Keepsake boxes</DocLink><DocLink href="/account#acc-gift" className="bk-fl">Gift reminders</DocLink></div></div>
        <div><p className="bk-foothead">Makers</p><div className="bk-footlinks"><DocLink href="/makers" className="bk-fl">Meet the makers</DocLink><DocLink href="/sell" className="bk-fl">Sell with Baksa</DocLink><DocLink href="/maker/sign-in" className="bk-fl">Maker sign in</DocLink></div></div>
        <div><p className="bk-foothead">Our world</p><div className="bk-footlinks"><DocLink href="/about" className="bk-fl">About us</DocLink><DocLink href="/dil-se-duniya-tak" className="bk-fl">Dil Se Duniya Tak</DocLink><DocLink href="/kala-samagam" className="bk-fl">Kala Sam&#257;gam</DocLink><DocLink href="/buzz-lab" className="bk-fl">The Buzz Lab</DocLink><DocLink href="/journal" className="bk-fl">The Journal</DocLink></div></div>
        <div><p className="bk-foothead">Help</p><div className="bk-footlinks"><DocLink href="/faqs" className="bk-fl">FAQs</DocLink><DocLink href="/track" className="bk-fl">Track an order</DocLink><DocLink href="/shipping" className="bk-fl">Shipping</DocLink><DocLink href="/returns" className="bk-fl">Returns and refunds</DocLink><DocLink href="/contact" className="bk-fl">Contact us</DocLink></div></div>
        <div><p className="bk-foothead">Policies</p><div className="bk-footlinks"><DocLink href="/terms" className="bk-fl">Terms and conditions</DocLink><DocLink href="/privacy" className="bk-fl">Privacy</DocLink><DocLink href="/cookies" className="bk-fl">Cookies</DocLink><DocLink href="/disclaimer" className="bk-fl">Disclaimer</DocLink></div></div>
      </div>
      <div className="bk-footwa">
        <p className="bk-footwacopy">New tales, maker stories and Kala Sam&#257;gam news, <em>on WhatsApp.</em></p>
        <DocLink href="/home#namaste" className="bk-footwabtn">Be the first to know &#8594;</DocLink>
      </div>
      <div className="bk-footbase">
        <span>&#169; {new Date().getFullYear()} Baksa Tales &middot; <a className="bk-fl" href="mailto:hello@baksatales.com">hello@baksatales.com</a></span>
        <span className="bk-footsocial"><a className="bk-fl" href="https://www.instagram.com/baksatales/" target="_blank" rel="noopener noreferrer">Instagram</a><a className="bk-fl" href="https://wa.me/917869845102" target="_blank" rel="noopener noreferrer">WhatsApp</a></span>
      </div>
    </footer>}
  </div></SiteDocumentContext.Provider>;
}
function ProductCard({ product, maker, saved, onToggle }: { product: Product; maker?: Maker; saved: boolean; onToggle: () => void }) {
  const labels=useContext(SiteDocumentContext)?.labels||{};
  return <article className="bk-card" data-testid={`card-product-${product.id}`}><Link className="bk-cardmedia" href={`/products/${product.slug}`} aria-label={`View ${product.name}`}><img src={imageUrl(product.image)} alt={product.name}/>{product.sample && <span className="bk-cardtag">Sample catalogue</span>}</Link><button className={`bk-heart ${saved ? 'active' : ''}`} aria-label={`${saved ? 'Remove' : labels['product.save']||'Save'} ${product.name}`} aria-pressed={saved} onClick={onToggle}><Heart size={18} fill={saved ? 'currentColor' : 'none'}/></button><div className="bk-cardcopy"><h3><Link href={`/products/${product.slug}`} style={{textDecoration:'none'}}>{product.name}</Link></h3><p>{maker?.brand || product.category}</p><div className="bk-cardprice">{money(product.pricePaise)}</div></div></article>;
}
function ProductGrid({ products, makers, saved, toggle }: { products: Product[]; makers: Maker[]; saved: string[]; toggle: (id: string) => void }) {
  if (!products.length) return <div className="bk-empty"><strong style={{font:'27px var(--bk-display)',color:'var(--bk-ink)'}}>Nothing in this edit just yet.</strong><p>Try a different filter or clear your search.</p></div>;
  return <div className="bk-productgrid">{products.map(p => <ProductCard key={p.id} product={p} maker={makers.find(m => m.id === p.makerId)} saved={saved.includes(p.id)} onToggle={() => toggle(p.id)}/>)}</div>;
}
function StoryPage({id,document:siteDoc,measure=true}:{id:string;document:SiteDocument;measure?:boolean}){
  const story=siteDoc.stories.find(s=>s.id===id&&s.visible);
  const labels=siteDoc.labels||{};
  const openedStory=useRef<string|null>(null);
  const [activeChapter,setActiveChapter]=useState(0);
  useEffect(()=>{setActiveChapter(0);},[id]);
  const storyPosition=siteDoc.stories.findIndex(s=>s.id===id)+1;
  useEffect(()=>{
    if(!measure||!story||openedStory.current===id)return;
    openedStory.current=id;
    trackEvent('story_opened',{...editorialKey('story',story.analyticsKey),story_position:storyPosition,sponsored:story.sponsored,sample:story.sample});
  },[id,measure,storyPosition,story]);
  useEffect(()=>{
    if(!story||story.chapters.length<2)return;
    const update=()=>{
      const chapters=story.chapters.map(chapter=>document.getElementById(`story-chapter-${chapter.id}`)).filter((node):node is HTMLElement=>!!node);
      let current=0;
      chapters.forEach((node,index)=>{if(node.getBoundingClientRect().top<=240)current=index;});
      setActiveChapter(current);
    };
    window.addEventListener('scroll',update,{passive:true});
    update();
    return()=>window.removeEventListener('scroll',update);
  },[story]);
  const jumpToChapter=(index:number)=>{
    const chapter=story?.chapters[index];
    if(!chapter)return;
    const reduceMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const target=document.getElementById(`story-chapter-${chapter.id}`);
    target?.scrollIntoView?.({behavior:siteDoc.theme.motion&&!reduceMotion?'smooth':'auto',block:'start'});
    target?.focus({preventScroll:true});
    setActiveChapter(index);
  };
  if(!story)return <main className="bk-formpage"><Seo title="Story not found" description="This editorial story is not currently available."/><span className="bk-eyebrow">A story not in this edit</span><h1>This chapter is not available.</h1><Link className="bk-btn" href="/makers">Meet the makers</Link></main>;
  return <main className="bk-story-page" onClickCapture={e=>{
    if(!measure||e.defaultPrevented||!(e.target instanceof Element))return;
    const anchor=e.target.closest('a');
    if(!anchor)return;
    // Read the app route, not the rendered href (which can include a preview base).
    const destination=commerceDestination(anchor.closest('.bk-story-cover')?siteHref(story.link.href):'/makers');
    if(destination)trackEvent('story_commerce_link_followed',{...editorialKey('story',story.analyticsKey),story_position:storyPosition,sponsored:story.sponsored,sample:story.sample,destination});
  }}><Seo title={story.title} description={story.intro}/>
    <div className="bk-story-mast"><span className="bk-story-mast-brand">{siteDoc.brand.name}<i> / </i>{labels['story.reading']||'A tale from the baksa'}</span></div>
    <header className="bk-story-cover">
      <div className="bk-story-cover-art"><img src={imageUrl(story.image)} alt={story.imageAlt}/><span className="bk-story-art-tag">{labels['story.today']||'Today’s Tale'}</span></div>
      <div className="bk-story-cover-copy">
        <span className="bk-eyebrow">{story.sponsored?'Sponsored placement':story.sample?'Sample catalogue story':'Maker story'}{story.sample?' · sample':''}</span>
        <p className="bk-story-maker">{story.maker}</p><h1>{story.title}</h1><p className="bk-story-intro">{story.intro}</p>
        <Link className="bk-btn secondary" href={siteHref(story.link.href)}>{story.link.label}<ArrowRight size={16}/></Link>
        <div className="bk-story-cover-note"><BookOpen size={15}/><span>{labels['story.chapters']||'A story in'} {story.chapters.length} {labels['story.chapterCount']||'chapters'}</span></div>
      </div>
    </header>
    {story.chapters.length>1&&<nav className="bk-story-contents" aria-label={labels['story.contents']||'In this tale'}>
      <span className="bk-story-contents-title">{labels['story.contents']||'In this tale'}</span>
      <div className="bk-story-stops">{story.chapters.map((chapter,i)=><button key={chapter.id} type="button" className={activeChapter===i?'active':''} aria-current={activeChapter===i?'step':undefined} onClick={()=>jumpToChapter(i)}><span>{String(i+1).padStart(2,'0')}</span>{chapter.title}</button>)}</div>
    </nav>}
    <div className="bk-story-reading">
      {story.chapters.map((chapter,i)=><article id={`story-chapter-${chapter.id}`} tabIndex={-1} className={`bk-story-chapter ${i%2?'reverse':''}`} key={chapter.id}>
        <div className="bk-story-chapter-copy"><span className="bk-story-chapter-no">{String(i+1).padStart(2,'0')} <i>/</i> {String(story.chapters.length).padStart(2,'0')}</span><span className="bk-eyebrow">{labels['story.chapter']||'Chapter'} {String(i+1).padStart(2,'0')}</span><h2>{chapter.title}</h2><p>{chapter.body}</p>{chapter.quote&&<blockquote>“{chapter.quote}”</blockquote>}
          {i<story.chapters.length-1&&<button type="button" className="bk-story-next" onClick={()=>jumpToChapter(i+1)}>{labels['story.nextChapter']||'Continue reading'}<ArrowRight size={15}/></button>}
        </div>{chapter.image&&<figure className="bk-story-chapter-figure"><img src={imageUrl(chapter.image)} alt={chapter.imageAlt}/><figcaption>{story.maker}<span>{labels['story.chapter']||'Chapter'} {String(i+1).padStart(2,'0')}</span></figcaption></figure>}
      </article>)}
    </div>
    <footer className="bk-story-end"><span className="bk-eyebrow">{labels['story.keepExploring']||'Keep exploring'}</span><h2>{labels['story.endTitle']||'There are more tales in the baksa.'}</h2><p>{labels['story.endText']||'Meet the makers and find the next story that stays with you.'}</p><Link className="bk-btn" href="/makers">{labels['story.endLink']||'Meet the makers'} <ArrowRight size={16}/></Link></footer>
  </main>;
}
function PageHeading({id,eyebrow,title,intro,description}:{id:string;eyebrow:string;title:string;intro:string;description:string}){
  const content=useSitePage(id);
  return <><Seo title={content?.title||title} description={content?.description||description}/><header className="bk-pagehead"><span className="bk-eyebrow">{content?.eyebrow||eyebrow}</span><h1>{content?.heading||title}</h1><p>{content?.intro||intro}</p>{content?.image&&<img className="bk-pagehead-image" src={imageUrl(content.image)} alt={content.imageAlt}/>}</header></>;
}

function ShopPage({ catalog, saved, toggle, makerOnly }: { catalog: Catalog; saved: string[]; toggle: (id:string)=>void; makerOnly?: string }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [maker, setMaker] = useState(makerOnly || '');
  const [budget, setBudget] = useState('');
  const [sort, setSort] = useState('curated');
  const makers = catalog.makers;
  const categories = [...new Set(catalog.products.map(p => p.category))];
  const matches = useMemo(() => catalog.products.filter(p => {
    const mk = makers.find(m => m.id === p.makerId);
    return (!maker || p.makerId === maker || mk?.slug === maker) &&
      (!category || p.category === category) &&
      (!budget || p.pricePaise <= Number(budget)) &&
      (!query || `${p.name} ${p.category} ${p.material} ${mk?.brand}`.toLowerCase().includes(query.toLowerCase()));
  }).sort((a,b) => sort === 'price-low' ? a.pricePaise - b.pricePaise : sort === 'price-high' ? b.pricePaise - a.pricePaise : sort === 'name' ? a.name.localeCompare(b.name) : 0), [catalog.products, makers, maker, category, budget, query, sort]);
  return <main><PageHeading id="shop" eyebrow="An edit with a point of view" title="The considered edit." intro="Objects chosen for the care in their making, and the meaning they carry when given." description="Shop handmade gifts, home objects and thoughtful pieces from independent makers."/><header className="bk-pagehead" style={{paddingTop:0}}>{catalog.sample&&<p className="bk-status">Sample catalogue · indicative prices and product details</p>}</header><section className="bk-catalog"><div className="bk-toolbar"><div className="bk-filters"><label className="bk-search"><Search size={17}/><input aria-label="Search products" placeholder="Search objects, craft, material…" value={query} onChange={e=>setQuery(e.target.value)}/></label><select className="bk-select" aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value)}><option value="">All crafts</option>{categories.map(c=><option key={c}>{c}</option>)}</select><select className="bk-select" aria-label="Filter by maker" value={maker} onChange={e=>setMaker(e.target.value)}><option value="">All makers</option>{makers.map(m=><option key={m.id} value={m.id}>{m.brand}</option>)}</select><select className="bk-select" aria-label="Filter by budget" value={budget} onChange={e=>setBudget(e.target.value)}><option value="">Any budget</option><option value="150000">Under ₹1,500</option><option value="300000">Under ₹3,000</option><option value="500000">Under ₹5,000</option></select></div><label>Sort <select className="bk-select" value={sort} onChange={e=>setSort(e.target.value)}><option value="curated">Curated</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="name">Name</option></select></label></div><p className="bk-muted">{matches.length} {matches.length === 1 ? 'piece' : 'pieces'} in this edit</p><ProductGrid products={matches} makers={makers} saved={saved} toggle={toggle}/></section></main>;
}
function MakersPage({ catalog }: { catalog: Catalog }) {
  return <main><PageHeading id="makers" eyebrow="People behind the work" title="Meet the makers." intro="Start with the work itself. Maker stories here stay close to the details provided in each catalogue listing." description="Meet independent makers represented in the Baksa Tales catalogue."/><header className="bk-pagehead" style={{paddingTop:0}}>{catalog.sample&&<p className="bk-status">Maker listings are sample catalogue entries.</p>}</header><section className="bk-catalog"><div className="bk-productgrid">{catalog.makers.map((m,i)=><article key={m.id} className="bk-panel" style={{padding:0,overflow:'hidden',margin:0}}><Link href={`/makers/${m.slug}`} style={{textDecoration:'none'}}><img src={imageUrl(m.image || ['t-bluelotus.webp','mu-box.webp','sv-sandhya.webp','an-range.webp'][i%4])} alt="" style={{width:'100%',height:290,objectFit:'cover',display:'block'}}/><div style={{padding:20}}><span className="bk-eyebrow">{m.craft}</span><h2 style={{fontSize:31,margin:'8px 0'}}>{m.brand}</h2><p className="bk-muted">{m.tagline}</p><span className="bk-textlink">Explore the story <ArrowRight size={15}/></span></div></Link></article>)}</div></section></main>;
}
function ProductPage({ catalog, product, makers, saved, toggle, add }: { catalog: Catalog; product?: Product; makers: Maker[]; saved: string[]; toggle:(id:string)=>void; add:(id:string,n:number)=>void }) {
  const [quantity, setQuantity] = useState(1);
  const labels=useContext(SiteDocumentContext)?.labels||{};
  if (!product) return <main className="bk-formpage"><Seo title="Piece not found" description="This piece is not available in the current catalogue."/><span className="bk-eyebrow">Not in this edit</span><h1>We couldn’t find that piece.</h1><Link className="bk-btn" href="/shop">Return to the edit</Link></main>;
  const maker = makers.find(m => m.id === product.makerId);
  const related = catalog.products.filter(p => p.makerId === product.makerId && p.id !== product.id).slice(0,4);
  return <main><Seo title={product.name} description={`${product.name} from ${maker?.brand || 'an independent maker'} — explore its story in the Baksa Tales catalogue.`}/><section className="bk-product-main"><p className="bk-muted"><Link href="/">Home</Link> / <Link href="/shop">The edit</Link> / {product.name}</p><div className="bk-product-layout"><img className="bk-product-mainimg" src={imageUrl(product.image)} alt={product.name}/><div className="bk-product-info"><span className="bk-eyebrow">{product.category}</span><h1>{product.name}</h1>{maker && <p className="bk-product-maker">By <Link href={`/makers/${maker.slug}`}>{maker.brand}</Link> · {maker.craft}</p>}<p className="bk-product-price">{money(product.pricePaise)}</p>{product.sample && <p className="bk-product-sample">Sample catalogue · indicative price</p>}<p className="bk-product-desc">{product.description}</p><div className="bk-product-detailrow"><Package size={18}/><span>{product.material}</span></div><div className="bk-product-detailrow"><BookOpen size={18}/><span>Dispatch estimate: usually {product.dispatchDays} days before dispatch. Delivery timing depends on destination and carrier.</span></div><div className="bk-product-detailrow"><Check size={18}/><span>{product.stock > 0 ? 'Availability shown in sample catalogue' : 'Currently shown as unavailable'}</span></div><div className="bk-product-buyrow"><div className="bk-quantity"><button aria-label="Decrease quantity" onClick={()=>setQuantity(q=>Math.max(1,q-1))}><Minus size={16}/></button><span>{quantity}</span><button aria-label="Increase quantity" onClick={()=>setQuantity(q=>Math.min(Math.max(1,product.stock),q+1))} disabled={quantity>=product.stock}><Plus size={16}/></button></div><button className="bk-btn" disabled={product.stock<=0} onClick={()=>add(product.id,quantity)}>{labels['product.add']||'Add to bag'} <ShoppingBag size={16}/></button><button className={`bk-iconbtn ${saved.includes(product.id)?'active':''}`} style={{border:'1px solid var(--bk-line)',borderRadius:2,minWidth:48}} onClick={()=>toggle(product.id)} aria-label={saved.includes(product.id)?'Remove from wishlist':labels['product.save']||'Save to wishlist'}><Heart fill={saved.includes(product.id)?'currentColor':'none'}/></button></div><div className="bk-preview-note">Please note: delivery estimates are not guaranteed dates. Checkout is unavailable while payment setup is being connected.</div><details className="bk-panel"><summary>About this listing</summary><p>Product information is drawn from the catalogue. No maker biography or additional product claims have been added.</p></details></div></div></section>{related.length>0&&<section className="bk-section"><div className="bk-sectionhead"><div><span className="bk-eyebrow">From this maker</span><h2>More from {maker?.brand}</h2></div></div><ProductGrid products={related} makers={makers} saved={saved} toggle={toggle}/></section>}</main>;
}
function MakerPage({ maker, catalog, saved, toggle }: { maker?: Maker; catalog: Catalog; saved:string[]; toggle:(id:string)=>void }) {
  if (!maker) return <main className="bk-formpage"><Seo title="Maker not found" description="This maker is not in the current catalogue."/><h1>Maker not found.</h1><Link className="bk-btn" href="/makers">Meet the makers</Link></main>;
  const items = catalog.products.filter(p => p.makerId === maker.id);
  return <main><Seo title={maker.brand} description={`${maker.brand}, ${maker.craft}. Maker story and work from the current catalogue.`}/><section className="bk-section bk-split"><img className="bk-storyimg" src={imageUrl(maker.image)} alt={`${maker.brand} catalogue image`}/><div className="bk-storycopy"><span className="bk-eyebrow">{maker.craft}{catalog.sample?' · sample catalogue':''}</span><h1 style={{fontSize:'clamp(44px,6vw,72px)',margin:'10px 0'}}>{maker.brand}</h1><h2 style={{fontSize:33}}>{maker.tagline}</h2><p>{maker.story}</p><p className="bk-muted">This page shares the maker description provided in the catalogue. No additional biography has been invented.</p>{catalog.sample&&<span className="bk-status">Maker profile · sample catalogue</span>}</div></section><section className="bk-section" style={{paddingTop:0}}><div className="bk-sectionhead"><div><span className="bk-eyebrow">The work</span><h2>Pieces by {maker.brand}</h2></div></div><ProductGrid products={items} makers={catalog.makers} saved={saved} toggle={toggle}/></section></main>;
}
function FinderPage() {
  const page=useSitePage('gift-finder');
  const labels=useContext(SiteDocumentContext)?.labels||{};
  const mutation = useFindGifts({mutation:{onSuccess:result=>{
    trackEvent('gift_finder_completed',{recommendation_count:result.matches.length,sample:result.sample});
  }}});
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState(['','','','']);
  const [budgetPaise,setBudget] = useState(300000);
  const steps = [
    {key:'recipient', title:labels['quiz.recipient.title']||labels['quiz.recipient']||'Who is this for?', prompt:'A little context can make a gift feel more personal.', options:['parent|A parent','partner|A partner','friend|A friend','colleague|A colleague','self|Myself']},
    {key:'occasion', title:labels['quiz.occasion.title']||labels['quiz.occasion']||'What brings you here?', prompt:'Or choose “just because”.', options:['diwali|Diwali','wedding|A wedding','birthday|A birthday','thanks|A thank you','housewarming|A new home','justbecause|Just because']},
    {key:'feeling', title:labels['quiz.feeling.title']||labels['quiz.feeling']||'What should it feel like?', prompt:'Choose the feeling you hope the gift carries.', options:['heart|From the heart','showstopper|A little showstopper','soother|Calm and comforting','thoughtful|Quietly thoughtful','explorer|For the curious']},
    {key:'budget', title:labels['quiz.budget.title']||labels['quiz.budget']||'What feels comfortable?', prompt:'Choose a range. You can change this later.', options:['150000|Under ₹1,500','300000|₹1,500–₹3,000','500000|₹3,000–₹5,000','10000000|Any budget']},
  ];
  const choose=(option:string) => { const value=option.split('|')[0];setAnswers(a=>a.map((v,i)=>i===step?value:v)); if(step===3)setBudget(Number(value)); };
  const next=() => { if(step<3){setStep(s=>s+1);return;} mutation.mutate({data:{recipient:answers[0],occasion:answers[1],feeling:answers[2],budgetPaise}}); };
   return <main className="bk-finder-wrap" onClickCapture={e=>{
     if(e.defaultPrevented||!(e.target instanceof Element)||!mutation.data)return;
     const card=e.target.closest('.bk-resultcard');
     if(!card)return;
     const position=Array.from(card.parentElement?.children||[]).indexOf(card);
     trackEvent('gift_recommendation_opened',{recommendation_position:position+1,sample:mutation.data.sample});
   }}><Seo title={page?.title||'Gift finder'} description={page?.description||'A guided gift finder with recommendations from the current catalogue.'}/><div className="bk-finder-intro"><span className="bk-eyebrow">{page?.eyebrow||'A thoughtful place to begin'}</span><h1>{page?.heading||'Find a gift with feeling.'}</h1><p>{page?.intro||'Four small questions help us look through the catalogue. Recommendations come from the current catalogue service, not live AI.'}</p><PageArtwork page={page}/></div><div className="bk-finder-card"><aside className="bk-finder-side"><div><span className="bk-eyebrow" style={{color:'#e5c37e'}}>A little guidance</span><h2>Start with what matters.</h2><p>Skip anything you are not sure about. You can go back and change an answer.</p></div><div><strong>Question {Math.min(step+1,4)} of 4</strong><div className="bk-finder-progress">{steps.map((_,i)=><i key={i} className={i<=step?'on':''}/>)}</div></div></aside><section className="bk-finder-content">{mutation.data ? <><span className="bk-eyebrow">Your gift edit</span><h2>A few pieces to consider.</h2><p>{mutation.data.message}</p>{mutation.data.sample&&<p className="bk-status">Recommendations from sample catalogue</p>}{mutation.data.matches.length ? <div className="bk-results">{mutation.data.matches.map(({product,reason}:GiftMatch)=><Link className="bk-resultcard" key={product.id} href={`/products/${product.slug}`}><img src={imageUrl(product.image)} alt=""/><div><strong>{product.name}</strong><small>{reason}</small><b>{money(product.pricePaise)}</b></div></Link>)}</div>:<p className="bk-empty">No matches for this combination. Try a broader budget or another feeling.</p>}<button className="bk-btn secondary" onClick={()=>{mutation.reset();setStep(0)}}>Start again</button></> : <>
    <span className="bk-eyebrow">{steps[step].key}</span><h2>{steps[step].title}</h2><p>{steps[step].prompt}</p><div className="bk-options">{steps[step].options.map(o=>{const [id,label]=o.split('|');return <button className={`bk-option ${answers[step]===id?'chosen':''}`} onClick={()=>choose(o)} key={o}>{labels[`quiz.${steps[step].key}.${id}`]||label}{answers[step]===id&&<Check size={16}/>}</button>})}</div>{mutation.isError&&<p className="bk-errorbox" role="alert">{errText(mutation.error)}</p>}<div className="bk-finder-controls"><button className="bk-skip" onClick={()=>{if(step>0)setStep(s=>s-1)}} disabled={step===0}>Back</button><div><button className="bk-skip" onClick={()=>{setAnswers(a=>a.map((v,i)=>i===step?'':v));if(step===3)setBudget(10000000);if(step<3)setStep(s=>s+1);else next()}}>Skip</button><button className="bk-btn" disabled={mutation.isPending} onClick={next}>{mutation.isPending?'Finding…':step===3?labels['quiz.results']||'Show my ideas':labels['quiz.next']||'Continue'} <ArrowRight size={15}/></button></div></div></>}</section></div></main>;
}

const corporatePurposes=['Client appreciation','Employee gifting','Hospitality','A wedding','Something else'];
function todayInIndia(){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const part=(type:string)=>parts.find(item=>item.type===type)?.value||'';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function CorporatePage() {
  const page=useSitePage('corporate');
  const document=useContext(SiteDocumentContext);
  const copy=(key:keyof typeof corporateCopy)=>document?.labels[key]??corporateCopy[key];
  const create = useCreateBrief();
  const [done,setDone]=useState<{id:string;message:string}|null>(null);
  const [values,setValues]=useState({purpose:'',quantity:'',budget:'',neededBy:'',contactName:'',company:'',reach:'',customization:'',deliveryCities:'',referenceUrl:'',message:''});
  const update=(key:keyof typeof values,value:string)=>setValues(v=>({...v,[key]:value}));
  const submit=(e:FormEvent)=>{
    e.preventDefault();
    if(create.isPending)return;
    setDone(null);
    const payload={
      purpose:values.purpose.trim(),quantity:Number(values.quantity),budgetPaise:Math.round(Number(values.budget)*100),
      neededBy:values.neededBy,contactName:values.contactName.trim(),company:values.company.trim(),
      ...(values.reach.includes('@')?{email:values.reach.trim()}:{}),reach:values.reach.trim(),
      ...(values.customization.trim()?{customization:values.customization.trim()}:{}),
      ...(values.deliveryCities.trim()?{deliveryCities:values.deliveryCities.trim()}:{}),
      ...(values.referenceUrl.trim()?{referenceUrl:values.referenceUrl.trim()}:{}),message:values.message.trim(),
    };
    create.mutate({data:payload},{onSuccess:r=>{if(r.id&&r.message)setDone(r)}});
  };
  return <main className="bk-formpage bk-corporate">
    <Seo title={page?.title||'Corporate gifting'} description={page?.description||'Share a brief for thoughtful corporate gifting from independent makers.'}/>
    <div className="bk-corporate-intro"><span className="bk-eyebrow">{page?.eyebrow||'Corporate gifting'}</span><h1>{page?.heading||'Gifts with a person inside.'}</h1><p>{page?.intro||'For employees, clients, guests and weddings. Share a few details and our team can explore a thoughtful fit with independent makers.'}</p>
      <div className="bk-corporate-visuals">{([1,2] as const).map(n=>copy(`corporate.reference.image${n}`)&&<figure key={n}><img src={imageUrl(copy(`corporate.reference.image${n}`))} alt={copy(`corporate.reference.alt${n}`)}/><figcaption>{copy(`corporate.reference.caption${n}`)}</figcaption></figure>)}<small>{copy('corporate.reference.note')}</small></div>
      <PageArtwork page={page}/>
    </div>
    <div className="bk-corporate-content">
      {done ? <div className="bk-success bk-brief-success" role="status"><span className="bk-eyebrow">Your note is with us</span><h2>Brief received</h2><p>{done.message}</p><p>The gifting team can review the details and follow up using the contact you provided. This is not an availability or delivery confirmation.</p><small>Reference {done.id}</small>{Number(values.quantity)>=200&&<p className="bk-muted">For 200 gifts or more, the team may discuss sharing the work across several makers; this depends on the brief and maker availability.</p>}<button className="bk-btn secondary" type="button" onClick={()=>setDone(null)}>Prepare another brief</button></div> : <form className="bk-form" onSubmit={submit}>
        <div className="bk-brief-intro"><span className="bk-eyebrow">{copy('corporate.form.eyebrow')}</span><h2>{copy('corporate.form.title')}</h2><p>{copy('corporate.form.intro')}</p></div>
        <fieldset className="bk-purpose-field"><legend>What are the gifts for?</legend><div className="bk-purpose-picks">{corporatePurposes.map(purpose=><button className={`bk-purpose-chip ${values.purpose===purpose?'selected':''}`} type="button" key={purpose} aria-pressed={values.purpose===purpose} onClick={()=>update('purpose',purpose)}>{purpose}</button>)}</div><label className="wide">A few words about the occasion<input required value={values.purpose} onChange={e=>update('purpose',e.target.value)} maxLength={200} placeholder="For example, a year-end thank you"/></label></fieldset>
        <label>How many gifts?<input type="number" min="1" max="100000" required value={values.quantity} onChange={e=>update('quantity',e.target.value)} placeholder="Number of gifts"/></label>
        <label>Budget per gift (₹)<input type="number" min="1" max="1000000" step="1" required value={values.budget} onChange={e=>update('budget',e.target.value)} placeholder="Approximate amount per gift"/><small>Enter an approximate amount for each gift, not the total.</small></label>
        <label>Needed by<input type="date" required min={todayInIndia()} value={values.neededBy} onChange={e=>update('neededBy',e.target.value)}/><small>We’ll discuss what may be possible after reviewing the brief.</small></label>
        <label>Your name<input required maxLength={150} value={values.contactName} onChange={e=>update('contactName',e.target.value)} autoComplete="name"/></label>
        <label>Company or organisation<input required maxLength={150} value={values.company} onChange={e=>update('company',e.target.value)} autoComplete="organization"/></label>
        <label className="wide">Work email or Indian mobile number<input type="text" required maxLength={150} value={values.reach} onChange={e=>update('reach',e.target.value)} placeholder="name@company.in or +91 98765 43210" autoComplete="email"/><small>Use a work email or a 10-digit Indian mobile number, with or without +91.</small></label>
        <details className="bk-brief-more wide"><summary>Add more detail (optional)</summary><div className="bk-form bk-brief-extra">
          <label className="wide">Customisation<textarea maxLength={1000} value={values.customization} onChange={e=>update('customization',e.target.value)} placeholder="Logo, personal notes, packaging preferences…"/></label>
          <label>Delivery cities<textarea maxLength={1000} value={values.deliveryCities} onChange={e=>update('deliveryCities',e.target.value)} placeholder="Cities or regions"/></label>
          <label>Reference link<input type="url" maxLength={500} value={values.referenceUrl} onChange={e=>update('referenceUrl',e.target.value)} placeholder="https://"/></label>
          <label className="wide">Anything else<textarea maxLength={4000} value={values.message} onChange={e=>update('message',e.target.value)} placeholder="Preferences, context or questions."/></label>
          <p className="bk-muted wide">Links are saved with your brief. File attachments are not available in this form.</p>
        </div></details>
        <p className="bk-brief-truth wide">Sending a brief is a first conversation, not a promise of stock, a maker match, a quote or a delivery date. Orders of 200+ may involve several makers; we can discuss this once we know more.</p>
        {create.isError&&<p className="bk-error wide" role="alert">{errText(create.error)}</p>}
        <button className="bk-btn bk-brief-submit" disabled={create.isPending}>{create.isPending?'Sending brief…':'Send my brief'} <ArrowRight size={16}/></button>
      </form>}
    </div>
  </main>;
}
function SellPage({user,v,setV}:{user:User|null;v:SellValues;setV:Dispatch<SetStateAction<SellValues>>}) {
  const page=useSitePage('sell');
  const apply=useApplyToSell();const [done,setDone]=useState<{id:string;message:string}|null>(null);
  const [authError,setAuthError]=useState('');
  const up=(key:keyof typeof v,value:string|boolean)=>setV(x=>({...x,[key]:value}));
  const submit=(e:FormEvent)=>{e.preventDefault();setAuthError('');if(!user?.email_confirmed_at){setAuthError('A verified sign-in is required before submitting a maker application. Your entries are still here.');return;}apply.mutate({data:{brand:v.brand,contactName:v.contactName,phone:v.phone,craft:v.craft,city:v.city,state:v.state,gstRegistered:v.gstRegistered,gstin:v.gstin||undefined,link:v.link||undefined}},{onSuccess:r=>setDone(r)});};
  return <main className="bk-formpage"><Seo title={page?.title||'Sell with Baksa Tales'} description={page?.description||'Introduce your handmade work to Baksa Tales.'}/><span className="bk-eyebrow">{page?.eyebrow||'For independent makers'}</span><h1>{page?.heading||'Introduce your work.'}</h1><p>{page?.intro||'Tell us a little about your practice. This is an application for consideration, not a promise of acceptance or a live seller account.'}</p><PageArtwork page={page}/>{done?<div className="bk-success" role="status"><h2>Application received</h2><p>{done.message}</p><small>Reference {done.id}</small></div>:<form className="bk-form" onSubmit={submit}>
    <label>Brand or studio name<input required maxLength={150} value={v.brand} onChange={e=>up('brand',e.target.value)}/></label><label>Your name<input required maxLength={150} value={v.contactName} onChange={e=>up('contactName',e.target.value)}/></label><label>Phone number<input required pattern="[6-9][0-9]{9}" inputMode="numeric" value={v.phone} onChange={e=>up('phone',e.target.value)} placeholder="10 digit Indian mobile number"/></label><label>Craft or practice<input required maxLength={200} value={v.craft} onChange={e=>up('craft',e.target.value)}/></label><label>City<input required maxLength={100} value={v.city} onChange={e=>up('city',e.target.value)}/></label><label>State<input required maxLength={100} value={v.state} onChange={e=>up('state',e.target.value)}/></label><label className="bk-check wide"><input type="checkbox" checked={v.gstRegistered} onChange={e=>up('gstRegistered',e.target.checked)}/> GST registered</label>{v.gstRegistered&&<label>GSTIN<input maxLength={15} value={v.gstin} onChange={e=>up('gstin',e.target.value)}/></label>}<label className="wide">Website or portfolio link (optional)<input type="url" maxLength={400} value={v.link} onChange={e=>up('link',e.target.value)} placeholder="https://"/></label>{(!user?.email_confirmed_at)&&<p className="bk-panel wide">Maker applications require a verified account. <Link href="/sign-in?returnTo=/sell">Sign in or create an account</Link>, then return to send this form.</p>}{authError&&<p className="bk-error" role="alert">{authError}</p>}{apply.isError&&<p className="bk-error" role="alert">{errText(apply.error)}</p>}<button className="bk-btn" disabled={apply.isPending}>{apply.isPending?'Sending application…':'Send application'} <ArrowRight size={16}/></button></form>}</main>;
}

function BagView({ catalog, cart, setCart, checkout = false, runtime }: { catalog: Catalog; cart: CartItem[]; setCart:(items:CartItem[])=>void; checkout?:boolean; runtime?:Runtime }) {
  const page=useSitePage(checkout?'checkout':'bag');
  const entries = cart.map(item=>({item,product:catalog.products.find(p=>p.id===item.productId)})).filter(x=>x.product) as {item:CartItem;product:Product}[];
  const total=entries.reduce((sum,e)=>sum+e.product.pricePaise*e.item.quantity,0);
  const groups = catalog.makers.map(m=>({maker:m,items:entries.filter(e=>e.product.makerId===m.id)})).filter(g=>g.items.length);
  return <main className="bk-formpage"><Seo title={page?.title||(checkout?'Checkout':'Your bag')} description={page?.description||(checkout?'Checkout setup information for your Baksa Tales bag.':'Review the pieces in your Baksa Tales bag.')}/><span className="bk-eyebrow">{page?.eyebrow||(checkout?'A note before checkout':'Your considered selection')}</span><h1>{page?.heading||(checkout?'Checkout':'Your bag')}</h1>{page?.intro&&<p>{page.intro}</p>}<PageArtwork page={page}/>
    {checkout ? <div className="bk-errorbox"><h2 style={{fontSize:30}}>Payment setup is not connected yet.</h2><p>Your bag is still here. No order has been created and no payment has been taken. {runtime?.payments ? 'Payment service is available, but checkout is not yet enabled on this storefront.' : 'The marketplace is not ready to accept payments.'}</p><Link className="bk-btn secondary" href="/bag">Return to your bag</Link></div> : <>
      {!entries.length?<div className="bk-empty"><strong style={{font:'30px var(--bk-display)',color:'var(--bk-ink)'}}>Your bag is waiting for a story.</strong><p>When something feels right, it will be kept here.</p><Link className="bk-btn" href="/shop">Explore the edit</Link></div>:<><div>{groups.map(group=><section className="bk-panel" key={group.maker.id}><h2>From {group.maker.brand}</h2>{group.items.map(({item,product})=><div className="bk-draweritem" key={item.productId}><Link href={`/products/${product.slug}`}><img src={imageUrl(product.image)} alt={product.name}/></Link><div><Link href={`/products/${product.slug}`} style={{font:'20px var(--bk-display)'}}>{product.name}</Link><p>{money(product.pricePaise)}</p><div className="bk-quantity"><button aria-label={`Decrease ${product.name}`} onClick={()=>setCart(cart.map(x=>x.productId===item.productId?{...x,quantity:Math.max(1,x.quantity-1)}:x))}><Minus size={14}/></button><span>{item.quantity}</span><button aria-label={`Increase ${product.name}`} onClick={()=>setCart(cart.map(x=>x.productId===item.productId?{...x,quantity:x.quantity+1}:x))}><Plus size={14}/></button></div></div><button className="bk-iconbtn" aria-label={`Remove ${product.name}`} onClick={()=>setCart(cart.filter(x=>x.productId!==item.productId))}><X size={18}/></button></div>)}</section>)}</div><div className="bk-panel"><div style={{display:'flex',justifyContent:'space-between',fontSize:18}}><span>Subtotal</span><strong>{money(total)}</strong></div><p className="bk-muted">Shipping and final availability are confirmed only when checkout is available.</p><Link className="bk-btn" href="/checkout">Continue to checkout <ArrowRight size={16}/></Link></div></>}</>}
  </main>;
}
function BagDrawer({ open, close, catalog, cart, setCart }: { open:boolean;close:()=>void;catalog:Catalog;cart:CartItem[];setCart:(items:CartItem[])=>void }) {
  const closeRef=useRef(close);closeRef.current=close;
  const dialogRef=useRef<HTMLElement>(null);
  useEffect(()=>{if(!open)return;const old=document.body.style.overflow;document.body.style.overflow='hidden';dialogRef.current?.querySelector<HTMLElement>('button')?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();closeRef.current()}if(e.key==='Tab'&&dialogRef.current){const a=Array.from(dialogRef.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input')).filter(x=>x.offsetParent!==null);const first=a[0],last=a.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}};window.addEventListener('keydown',key);return()=>{document.body.style.overflow=old;window.removeEventListener('keydown',key)}},[open]);
  if(!open)return null;
  const items=cart.map(i=>({i,p:catalog.products.find(p=>p.id===i.productId)})).filter(x=>x.p) as {i:CartItem;p:Product}[];
  return <div className="bk-drawerback" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><aside className="bk-drawer" role="dialog" aria-modal="true" aria-label="Shopping bag" ref={dialogRef}><header className="bk-drawerhead"><h2>Your bag</h2><button className="bk-iconbtn" aria-label="Close bag" onClick={close}><X/></button></header>{items.length? <>{items.map(({i,p})=><div className="bk-draweritem" key={p.id}><img src={imageUrl(p.image)} alt={p.name}/><div><strong>{p.name}</strong><p>{money(p.pricePaise)}</p><div className="bk-quantity"><button aria-label="Decrease quantity" onClick={()=>setCart(cart.map(x=>x.productId===p.id?{...x,quantity:Math.max(1,x.quantity-1)}:x))}><Minus size={14}/></button><span>{i.quantity}</span><button aria-label="Increase quantity" onClick={()=>setCart(cart.map(x=>x.productId===p.id?{...x,quantity:x.quantity+1}:x))}><Plus size={14}/></button></div></div><button className="bk-iconbtn" aria-label={`Remove ${p.name}`} onClick={()=>setCart(cart.filter(x=>x.productId!==p.id))}><X size={17}/></button></div>)}<div style={{marginTop:'auto',borderTop:'1px solid var(--bk-line)',paddingTop:18}}><p>Subtotal <strong style={{float:'right'}}>{money(items.reduce((s,x)=>s+x.p.pricePaise*x.i.quantity,0))}</strong></p><Link className="bk-btn" style={{width:'100%'}} href="/bag" onClick={close}>View bag</Link></div></>:<div className="bk-empty" style={{margin:'auto 0'}}><strong style={{font:'28px var(--bk-display)',color:'var(--bk-ink)'}}>A little room for something meaningful.</strong><p>Your bag is empty.</p><Link className="bk-btn" href="/shop" onClick={close}>Explore the edit</Link></div>}</aside></div>;
}
const validReturnPath=(p:string|null)=>p&&(p.startsWith('/maker')||p.startsWith('/admin')||p==='/sell'||p==='/account')?p:null;
type SignInRole='buyer'|'maker'|'admin';
function SignInForm({role,runtime,client,user,workspace,returnTo}:{role:SignInRole;runtime?:Runtime;client:SupabaseClient|null;user:User|null;workspace:Workspace|undefined;returnTo:string}){
  const search=useSearch();
  const roleDestination=workspace?.roles.includes('admin')?'/admin':workspace?.roles.includes('maker')?'/maker/sahayak':'/account';
  const rawReturn=validReturnPath(new URLSearchParams(search).get('returnTo'));
  // /sell and /account are not role-specific destinations — always defer to roleDestination when workspace loads
  const requestedReturn=(rawReturn==='/sell'||rawReturn==='/account')?null:rawReturn;
  const destination=requestedReturn||(user&&workspace?roleDestination:null)||returnTo||'/account';
  const [,navigate]=useLocation();const [signup,setSignup]=useState(role==='buyer');const [forgot,setForgot]=useState(false);const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
  useEffect(()=>{if(user&&(workspace!==undefined||!runtime?.auth))navigate(destination)},[user,workspace,runtime?.auth,navigate,destination]);
  const submit=async(e:FormEvent)=>{e.preventDefault();setError('');setMessage('');if(!client)return;setBusy(true);try{
    if(forgot){const redirectTo=`${window.location.origin}/reset-password`;const result=await client.auth.resetPasswordForEmail(email,{redirectTo});if(result.error)throw result.error;setMessage('Check your email for a password reset link. It expires in 1 hour.');setForgot(false);}
    else{const result=signup?await client.auth.signUp({email,password}):await client.auth.signInWithPassword({email,password});if(result.error)throw result.error;if(signup&&!result.data.session)setMessage('Check your email to confirm your account, then sign in.');else if(result.data.user)setMessage('You are signed in.');}
  }catch(e){setError((e as Error).message||'Authentication could not be completed.')}finally{setBusy(false)}};
  if(!runtime?.auth||!client)return <div className="bk-panel"><h2>Sign-in is not connected yet.</h2><p>{runtime?.message||'The marketplace owner needs to connect Supabase authentication before accounts can be created.'}</p><span className="bk-status">No demo account or simulated login</span></div>;
  if(forgot)return <form className="bk-form" onSubmit={submit}><p style={{marginBottom:12,fontSize:14,color:'var(--bk-muted)'}}>Enter your email address and we will send you a link to reset your password.</p><label className="wide">Email address<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>{error&&<p className="bk-error" role="alert">{error}</p>}{message&&<p className="bk-success" role="status">{message}</p>}<button className="bk-btn" disabled={busy}>{busy?'Sending…':'Send reset link'}</button><button type="button" className="bk-btn secondary" onClick={()=>{setForgot(false);setError('');setMessage('')}}>Back to sign in</button></form>;
  return <form className="bk-form" onSubmit={submit}><label className="wide">Email address<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="wide">Password<input required type="password" autoComplete={signup?'new-password':'current-password'} minLength={6} value={password} onChange={e=>setPassword(e.target.value)}/></label>{error&&<p className="bk-error" role="alert">{error}</p>}{message&&<p className="bk-success" role="status">{message}</p>}<button className="bk-btn" disabled={busy}>{busy?'Please wait…':signup?'Create account':'Sign in'}</button>{role!=='admin'&&<button type="button" className="bk-btn secondary" onClick={()=>{setSignup(v=>!v);setError('');setMessage('')}}>{signup?'Already have an account? Sign in':'New here? Create a free account'}</button>}{!signup&&<button type="button" className="bk-btn secondary" style={{fontSize:13}} onClick={()=>{setForgot(true);setError('');setMessage('')}}>Forgot password?</button>}</form>;
}
function ResetPasswordPage({client,clientLoading}:{client:SupabaseClient|null;clientLoading:boolean}){
  const [,navigate]=useLocation();
  const [password,setPassword]=useState('');const [confirm,setConfirm]=useState('');const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);const [ready,setReady]=useState(false);
  // Detect recovery token from hash synchronously — it will be present even before Supabase fires the event
  const hasRecoveryHash=window.location.hash.includes('type=recovery');
  useEffect(()=>{
    if(!client)return;
    const {data:{subscription}}=client.auth.onAuthStateChange((event)=>{if(event==='PASSWORD_RECOVERY')setReady(true);});
    // Supabase auto-exchanges the hash on client creation; if already done, check current session
    client.auth.getSession().then(({data})=>{if(data.session)setReady(true);});
    return ()=>subscription.unsubscribe();
  },[client]);
  const submit=async(e:FormEvent)=>{e.preventDefault();setError('');if(!client)return;if(password!==confirm){setError('Passwords do not match.');return;}setBusy(true);try{const result=await client.auth.updateUser({password});if(result.error)throw result.error;setMessage('Your password has been updated. Redirecting to sign in…');setTimeout(()=>navigate('/sign-in'),2000);}catch(e){setError((e as Error).message||'Password could not be updated.')}finally{setBusy(false)}};
  return <main className="bk-formpage" style={{maxWidth:480}}><Seo title="Reset password" description="Set a new password for your Baksa Tales account."/><span className="bk-eyebrow">Password reset</span><h1>Set a new password.</h1>
    {clientLoading||(!client&&hasRecoveryHash)?<div className="bk-skeleton"/>:
    !client?<p className="bk-errorbox">Authentication is not connected. Contact the marketplace owner.</p>:
    !ready?<div className="bk-panel"><p>Looking for your reset link…</p><p style={{fontSize:13,color:'var(--bk-muted)'}}>If you arrived here directly, use the link in your reset email. It expires in 1 hour.</p><Link className="bk-btn secondary" href="/sign-in">Back to sign in</Link></div>:
    message?<p className="bk-success" role="status">{message}</p>:
    <form className="bk-form" onSubmit={submit}><label className="wide">New password<input required type="password" autoComplete="new-password" minLength={6} value={password} onChange={e=>setPassword(e.target.value)}/></label><label className="wide">Confirm new password<input required type="password" autoComplete="new-password" minLength={6} value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>{error&&<p className="bk-error" role="alert">{error}</p>}<button className="bk-btn" disabled={busy}>{busy?'Updating…':'Update password'}</button></form>}
  </main>;
}
function SignInPage({ runtime, runtimeLoading, client, user, workspace, returnTo }: { runtime?:Runtime;runtimeLoading:boolean;client:SupabaseClient|null;user:User|null;workspace:Workspace|undefined;returnTo:string }) {
  const search=useSearch();
  const requestedReturn=validReturnPath(new URLSearchParams(search).get('returnTo'));
  const hintRole:SignInRole|null=requestedReturn?.startsWith('/maker')||requestedReturn==='/sell'?'maker':null;
  const [role,setRole]=useState<SignInRole>(hintRole||(requestedReturn==='/account'?'buyer':'buyer'));
  const roleConfig:{[K in Exclude<SignInRole,'admin'>]:{label:string;eyebrow:string;heading:string;desc:string;icon:string}}={
    buyer:{label:'Shop',eyebrow:'For shoppers',heading:'Welcome back, shopper.',desc:'Browse gifts, track orders, and save your favourites.', icon:'🛍️'},
    maker:{label:'Sell',eyebrow:'For independent makers',heading:'Maker workspace.',desc:'Manage your products, orders, and brand profile.', icon:'🏺'},
  };
  const cfg=roleConfig[role as Exclude<SignInRole,'admin'>];
  return <main className="bk-formpage" style={{maxWidth:720}}><Seo title="Sign in" description="Sign in to your Baksa Tales account."/>
    <div style={{display:'flex',gap:8,marginBottom:24}}>
      {(['buyer','maker'] as Exclude<SignInRole,'admin'>[]).map(r=><button key={r} type="button" onClick={()=>setRole(r)} className={role===r?'bk-btn':'bk-btn secondary'} style={{flex:1,fontSize:13}}>{roleConfig[r].icon} {roleConfig[r].label}</button>)}
    </div>
    <span className="bk-eyebrow">{cfg.eyebrow}</span>
    <h1>{cfg.heading}</h1>
    <p>{cfg.desc}</p>
    {runtimeLoading?<div className="bk-skeleton"/>:<SignInForm role={role} runtime={runtime} client={client} user={user} workspace={workspace} returnTo={returnTo}/>}
    {role==='maker'&&<p style={{marginTop:16,fontSize:13,color:'var(--bk-muted)'}}>New maker? <Link href="/sell">Apply to sell with us →</Link></p>}
  </main>;
}
function AcademyPage(){const page=useSitePage('academy');return <main className="bk-formpage"><Seo title={page?.title||'Baksa Academy'} description={page?.description||'Information about upcoming Baksa Academy classes.'}/><span className="bk-eyebrow">{page?.eyebrow||'Learn, share, make'}</span><h1>{page?.heading||'Baksa Academy.'}</h1><p>{page?.intro||'A future home for practical learning around craft, small creative businesses and the thoughtful work of making.'}</p><PageArtwork page={page}/><div className="bk-panel"><h2>Classes are not open yet.</h2><p>We are shaping the programme. There are no enrolments or scheduled classes to book at this time.</p><Link className="bk-btn secondary" href="/sell">For maker enquiries <ArrowRight size={16}/></Link></div></main>}
function BuyerOrderList(){const q=useGetOperations({query:{queryKey:getGetOperationsQueryKey()}});return <div className="bk-panel"><h2>Your orders</h2>{q.isLoading?<div className="bk-skeleton"/>:q.isError?<><p className="bk-errorbox">{errText(q.error)}</p><button className="bk-btn secondary" onClick={()=>void q.refetch()}>Retry</button></>:q.data?.orders.length?<><p>Recent order records available to your account; the feed returns up to 100 recent records per category.</p>{q.data.orders.map(o=><article className="bk-account-order" key={o.id}><div><strong>{o.ref}</strong><small>{new Date(o.createdAt).toLocaleDateString()}</small></div><div><span>{o.status}</span><small>Payment: {o.paymentStatus}</small></div><b>{money(o.totalPaise)}</b>{o.trackingNumber&&<small className="tracking">Tracking · {o.carrier} · {o.trackingNumber}</small>}</article>)}</>:<div className="bk-empty"><strong>No order records yet.</strong><p>Orders appear here when the service returns them. A checkout attempt is not treated as a paid order.</p></div>}</div>}

const OCCASION_OPTIONS=['Birthday','Anniversary','Housewarming','Baby shower','Wedding','Just because','Thank you','Festival','Corporate'];
const STYLE_OPTIONS=['Handcrafted','Sustainable','Minimal','Colourful','Traditional','Contemporary','Rustic','Luxe'];
const BUDGET_MAX_PAISE=10000000; // ₹1 crore

type AvatarVibe={icon:string;name:string;desc:string;theme:Record<string,string>};
const AVATAR_VIBES:AvatarVibe[]=[
  {icon:'◈',name:'The Gifter',desc:'Warm & generous',theme:{'--bk-paper':'#fdf4f0','--bk-cream':'#f9e4dc','--bk-crimson':'#b5343a','--bk-teal':'#7c4a5c','--bk-gold':'#c47a5a','--bk-ink':'#3a1a1a','--bk-line':'#f0d0c5'}},
  {icon:'◇',name:'The Dreamer',desc:'Soft & poetic',theme:{'--bk-paper':'#fdf6f9','--bk-cream':'#f9e8f0','--bk-crimson':'#b5426d','--bk-teal':'#4a6e6a','--bk-gold':'#c47a9a','--bk-ink':'#2e1a2a','--bk-line':'#f0d4e4'}},
  {icon:'◉',name:'The Free Spirit',desc:'Breezy & curious',theme:{'--bk-paper':'#f5f7fd','--bk-cream':'#e8edfa','--bk-crimson':'#3d5bb5','--bk-teal':'#3a7a6e','--bk-gold':'#7a8fc4','--bk-ink':'#1a2040','--bk-line':'#d4daf0'}},
  {icon:'✦',name:'The Sparkler',desc:'Bold & radiant',theme:{'--bk-paper':'#fffbf0','--bk-cream':'#fef3cc','--bk-crimson':'#8b6200','--bk-teal':'#4a5e2a','--bk-gold':'#c4a020','--bk-ink':'#2a2000','--bk-line':'#f0e4a0'}},
  {icon:'◬',name:'The Grounded One',desc:'Earthy & calm',theme:{'--bk-paper':'#f4f8f4','--bk-cream':'#e4eed8','--bk-crimson':'#2e6040','--bk-teal':'#4a7a3a','--bk-gold':'#6a9a4a','--bk-ink':'#1a2e1a','--bk-line':'#c8dca8'}},
  {icon:'⬡',name:'The Lotus',desc:'Serene & sacred',theme:{'--bk-paper':'#fdf5fb','--bk-cream':'#f5e0f5','--bk-crimson':'#7a3a8a','--bk-teal':'#5a3a7a','--bk-gold':'#b07ac0','--bk-ink':'#2a102a','--bk-line':'#e8c0f0'}},
  {icon:'◭',name:'The Artist',desc:'Creative & vivid',theme:{'--bk-paper':'#fefaf5','--bk-cream':'#faecd8','--bk-crimson':'#c04020','--bk-teal':'#2a6a7a','--bk-gold':'#d47a20','--bk-ink':'#251510','--bk-line':'#e8d4a8'}},
  {icon:'▣',name:'The Craftsperson',desc:'Rooted & textured',theme:{'--bk-paper':'#fbf6ee','--bk-cream':'#f3e8d2','--bk-crimson':'#7a3a1a','--bk-teal':'#34514b','--bk-gold':'#a97820','--bk-ink':'#30251f','--bk-line':'#dfd3c2'}},
  {icon:'◑',name:'The Night Owl',desc:'Mysterious & deep',theme:{'--bk-paper':'#f0f0f8','--bk-cream':'#e0e0f0','--bk-crimson':'#5a3a9a','--bk-teal':'#2a4a7a','--bk-gold':'#9a80c8','--bk-ink':'#0e0e2a','--bk-line':'#c0b8e0'}},
  {icon:'✳',name:'The Shining One',desc:'Bright & warm',theme:{'--bk-paper':'#fffcf0','--bk-cream':'#fff5d0','--bk-crimson':'#9a6a00','--bk-teal':'#3a5a4a','--bk-gold':'#d4a800','--bk-ink':'#1e1800','--bk-line':'#f0e098'}},
];
const DEFAULT_THEME:Record<string,string>={'--bk-paper':'#fbf7ed','--bk-cream':'#f3ead9','--bk-crimson':'#791f2e','--bk-teal':'#34514b','--bk-gold':'#a9781f','--bk-ink':'#30251f','--bk-line':'#dfd3c2'};
function applyVibeTheme(theme:Record<string,string>){
  const el=document.querySelector('.baksa') as HTMLElement|null;
  if(!el)return;
  Object.entries(theme).forEach(([k,v])=>el.style.setProperty(k,v));
}

function ProfileCompletion({pct,fields}:{pct:number;fields:{label:string;done:boolean}[]}){
  const missing=fields.filter(f=>!f.done);
  return <div style={{background:'var(--bk-surface,#faf9f7)',border:'1px solid var(--bk-line,#e8e4de)',borderRadius:8,padding:20,marginBottom:20}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10}}>
      <strong style={{fontSize:15}}>Profile {pct}% complete</strong>
      {pct===100?<span style={{color:'#22c55e',fontWeight:600}}>✓ All done!</span>:<span style={{fontSize:13,color:'var(--bk-muted,#888)'}}>Add {missing.length} more {missing.length===1?'detail':'details'}</span>}
    </div>
    <div style={{height:8,background:'var(--bk-line,#e8e4de)',borderRadius:4,overflow:'hidden',marginBottom:12}}>
      <div style={{height:'100%',width:`${pct}%`,background:'linear-gradient(90deg,#c084fc,#818cf8)',borderRadius:4,transition:'width 0.6s ease'}}/>
    </div>
    <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
      {fields.map(f=><span key={f.label} style={{fontSize:12,padding:'3px 10px',borderRadius:20,background:f.done?'#f0fdf4':'#fef9ef',color:f.done?'#16a34a':'#92400e',border:`1px solid ${f.done?'#bbf7d0':'#fde68a'}`}}>{f.done?'✓ ':''}{f.label}</span>)}
    </div>
  </div>;
}

function ChipPicker({options,selected,onChange,max}:{options:string[];selected:string[];onChange:(v:string[])=>void;max?:number}){
  return <div style={{display:'flex',flexWrap:'wrap',gap:8,marginTop:8}}>
    {options.map(o=>{const on=selected.includes(o);return <button key={o} type="button" onClick={()=>onChange(on?selected.filter(x=>x!==o):max&&selected.length>=max?selected:[...selected,o])} style={{padding:'6px 14px',borderRadius:20,border:`1px solid ${on?'#818cf8':'var(--bk-line,#e8e4de)'}`,background:on?'#ede9fe':'transparent',color:on?'#4f46e5':'inherit',cursor:'pointer',fontSize:13,fontWeight:on?600:400,transition:'all 0.15s'}}>{o}</button>;})}
  </div>;
}

function BudgetSlider({value,onChange}:{value:number|null;onChange:(v:number)=>void}){
  const paise=value??0;
  // log scale: 0 → ₹500, 100 → ₹1cr
  const SLIDER_MIN=50000; // ₹500 min
  const toSlider=(p:number)=>p<=0?0:Math.round(Math.log(p/SLIDER_MIN)/Math.log(BUDGET_MAX_PAISE/SLIDER_MIN)*100);
  const fromSlider=(s:number)=>s<=0?SLIDER_MIN:Math.round(SLIDER_MIN*Math.pow(BUDGET_MAX_PAISE/SLIDER_MIN,s/100));
  const sliderVal=value?toSlider(paise):0;
  const fmt=(p:number)=>{
    if(p>=10000000)return '₹1 Cr';
    if(p>=100000)return `₹${(p/100000).toFixed(p%100000===0?0:1)} L`;
    if(p>=1000)return `₹${(p/100).toLocaleString('en-IN')}`;
    return `₹${p/100}`;
  };
  return <div style={{marginTop:4}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',marginBottom:10}}>
      <span style={{fontSize:13,color:'var(--bk-muted,#888)'}}>Up to</span>
      <strong style={{fontSize:22,color:'var(--bk-crimson,#791f2e)',letterSpacing:'-0.5px'}}>{value?fmt(paise):'Not set'}</strong>
    </div>
    <input type="range" min={0} max={100} value={sliderVal}
      onChange={e=>{const v=Number(e.target.value);onChange(v===0?SLIDER_MIN:fromSlider(v));}}
      style={{width:'100%',accentColor:'var(--bk-gold,#a9781f)',height:4,cursor:'pointer'}}
    />
    <div style={{display:'flex',justifyContent:'space-between',fontSize:11,color:'var(--bk-muted,#888)',marginTop:4}}>
      <span>₹500</span><span>₹5k</span><span>₹50k</span><span>₹5L</span><span>₹1Cr</span>
    </div>
  </div>;
}

function BuyerProfileCard({workspace,user,supabase,setLocation}:{workspace:Workspace|undefined;user:User|null;supabase:SupabaseClient|null;setLocation:(p:string)=>void}){
  const bp=workspace?.buyerProfile;
  const qc=useQueryClient();
  const [draft,setDraft]=useState<BuyerProfileInput>({
    fullName:bp?.fullName||'',phone:bp?.phone||'',avatarUrl:bp?.avatarUrl||'',
    occasionPrefs:bp?.occasionPrefs||[],stylePrefs:bp?.stylePrefs||[],
    budgetMaxPaise:bp?.budgetMaxPaise??null,
  });
  const [saved,setSaved]=useState(false);
  const saveMut=useSaveBuyerProfile();
  useEffect(()=>{if(bp){setDraft({fullName:bp.fullName||'',phone:bp.phone||'',avatarUrl:bp.avatarUrl||'',occasionPrefs:bp.occasionPrefs||[],stylePrefs:bp.stylePrefs||[],budgetMaxPaise:bp.budgetMaxPaise??null})}},[bp?.fullName,bp?.phone,bp?.avatarUrl]);
  useEffect(()=>{
    const vibe=AVATAR_VIBES.find(v=>v.icon===bp?.avatarUrl);
    applyVibeTheme(vibe?vibe.theme:DEFAULT_THEME);
    return ()=>{applyVibeTheme(DEFAULT_THEME)};
  },[bp?.avatarUrl]);
  const pickAvatar=(icon:string)=>{
    setDraft(d=>({...d,avatarUrl:icon}));
    const vibe=AVATAR_VIBES.find(v=>v.icon===icon);
    applyVibeTheme(vibe?vibe.theme:DEFAULT_THEME);
    qc.setQueriesData<Workspace>({queryKey:getGetWorkspaceQueryKey()},(old)=>{
      if(!old)return old;
      return {...old,buyerProfile:{...old.buyerProfile,avatarUrl:icon,fullName:old.buyerProfile?.fullName??'',phone:old.buyerProfile?.phone??'',occasionPrefs:old.buyerProfile?.occasionPrefs??[],stylePrefs:old.buyerProfile?.stylePrefs??[],budgetMaxPaise:old.buyerProfile?.budgetMaxPaise??null}};
    });
  };
  const fields=[
    {label:'Your name',done:!!(draft.fullName?.trim())},
    {label:'Phone',done:!!(draft.phone?.trim())},
    {label:'Gift occasions',done:!!(draft.occasionPrefs&&draft.occasionPrefs.length>0)},
    {label:'Style taste',done:!!(draft.stylePrefs&&draft.stylePrefs.length>0)},
    {label:'Budget comfort',done:draft.budgetMaxPaise!=null&&draft.budgetMaxPaise>0},
  ];
  const pct=Math.round(fields.filter(f=>f.done).length/fields.length*100);
  const activeVibe=AVATAR_VIBES.find(v=>v.icon===draft.avatarUrl);
  return <div>
    <ProfileCompletion pct={pct} fields={fields}/>
    <form className="bk-form" onSubmit={e=>{e.preventDefault();saveMut.mutate({data:draft},{onSuccess:()=>{
      setSaved(true);
      setTimeout(()=>{
        const params=new URLSearchParams();
        if(draft.budgetMaxPaise)params.set('budget',String(draft.budgetMaxPaise));
        setLocation(`/shop${params.toString()?'?'+params.toString():''}`);
      },800);
    }});}}>
      <div className="wide">
        <p style={{fontWeight:600,marginBottom:6,color:'var(--bk-ink,#1a1612)',fontSize:13,textTransform:'uppercase',letterSpacing:'0.08em'}}>Your vibe</p>
        {activeVibe&&<div style={{display:'inline-flex',alignItems:'center',gap:10,padding:'8px 16px',borderRadius:999,background:'var(--bk-cream)',border:'1px solid var(--bk-gold)',marginBottom:12,transition:'all 0.4s'}}>
          <span style={{fontSize:18,lineHeight:1,fontFamily:'monospace',color:'var(--bk-gold)'}}>{activeVibe.icon}</span>
          <div><strong style={{fontSize:13,color:'var(--bk-crimson)',letterSpacing:'0.02em'}}>{activeVibe.name}</strong><span style={{fontSize:12,color:'var(--bk-muted)',marginLeft:8}}>{activeVibe.desc}</span></div>
        </div>}
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))',gap:6,marginTop:4}}>
          {AVATAR_VIBES.map(v=>{const on=draft.avatarUrl===v.icon;return <button key={v.icon} type="button" onClick={()=>pickAvatar(v.icon)} style={{padding:'12px 10px',borderRadius:8,border:`1px solid ${on?'var(--bk-gold)':'var(--bk-line,#e8e4de)'}`,background:on?'var(--bk-cream)':'transparent',cursor:'pointer',textAlign:'left',transition:'all 0.15s',boxShadow:on?'0 2px 8px #00000012':'none'}}>
            <div style={{fontSize:16,lineHeight:1,marginBottom:5,fontFamily:'monospace',color:on?'var(--bk-gold)':'var(--bk-muted)'}}>{v.icon}</div>
            <div style={{fontSize:12,fontWeight:600,color:on?'var(--bk-crimson)':'var(--bk-ink)',letterSpacing:'0.01em'}}>{v.name}</div>
            <div style={{fontSize:11,color:'var(--bk-muted)',marginTop:1}}>{v.desc}</div>
          </button>;})}
        </div>
      </div>
      <label className="wide">What should we call you?<input value={draft.fullName||''} onChange={e=>setDraft(d=>({...d,fullName:e.target.value}))} placeholder="Your name" autoComplete="given-name"/></label>
      <label className="wide">Phone (for order updates)<input value={draft.phone||''} onChange={e=>setDraft(d=>({...d,phone:e.target.value}))} placeholder="10-digit mobile" type="tel" autoComplete="tel"/></label>
      <div className="wide" style={{marginTop:20}}>
        <p style={{fontWeight:600,marginBottom:4,color:'var(--bk-ink,#1a1612)',fontSize:13,textTransform:'uppercase',letterSpacing:'0.08em'}}>What are you gifting for?</p>
        <p style={{fontSize:13,color:'var(--bk-muted,#888)',marginBottom:0}}>Pick the moments that matter — we'll show you relevant picks.</p>
        <ChipPicker options={OCCASION_OPTIONS} selected={draft.occasionPrefs||[]} onChange={v=>setDraft(d=>({...d,occasionPrefs:v}))}/>
      </div>
      <div className="wide" style={{marginTop:20}}>
        <p style={{fontWeight:600,marginBottom:4,color:'var(--bk-ink,#1a1612)',fontSize:13,textTransform:'uppercase',letterSpacing:'0.08em'}}>How do you like it?</p>
        <p style={{fontSize:13,color:'var(--bk-muted,#888)',marginBottom:0}}>Pick up to 4 — helps us surface pieces you'll love.</p>
        <ChipPicker options={STYLE_OPTIONS} selected={draft.stylePrefs||[]} onChange={v=>setDraft(d=>({...d,stylePrefs:v}))} max={4}/>
      </div>
      <div className="wide" style={{marginTop:20}}>
        <p style={{fontWeight:600,marginBottom:8,color:'var(--bk-ink,#1a1612)',fontSize:13,textTransform:'uppercase',letterSpacing:'0.08em'}}>Gift budget</p>
        <BudgetSlider value={draft.budgetMaxPaise??null} onChange={v=>setDraft(d=>({...d,budgetMaxPaise:v}))}/>
      </div>
      {saveMut.isError&&<p className="bk-error">{errText(saveMut.error)}</p>}
      {saved&&<p className="bk-success" role="status">Saved — taking you to the shop…</p>}
      <button className="bk-btn" disabled={saveMut.isPending} style={{marginTop:8}}>{saveMut.isPending?'Saving…':'Save & explore picks'}</button>
    </form>
    <div style={{marginTop:24,paddingTop:16,borderTop:'1px solid var(--bk-line,#e8e4de)',display:'flex',gap:12,flexWrap:'wrap'}}>
      <button className="bk-btn secondary" onClick={async()=>{await supabase?.auth.signOut();setLocation('/');}}>Sign out</button>
    </div>
  </div>;
}


const buyerLinks = [
  { label: 'Account',  href: '/account',   icon: Home },
  { label: 'Orders',   href: '/orders',    icon: ListOrdered },
  { label: 'Wishlist', href: '/wishlist',  icon: Heart },
  { label: 'Profile',  href: '/account',   icon: UserIcon },
];

interface BuyerShellProps {
  path: string;
  workspace: Workspace | undefined;
  user: User | null;
  onSignOut?: () => void;
  children: ReactNode;
}

function BuyerShell({ path, workspace, user, onSignOut, children }: BuyerShellProps) {
  const active = buyerLinks.find(l => l.href === path)?.label ?? 'Account';
  const bp = workspace?.buyerProfile;
  const displayName = bp?.fullName ? bp.fullName.split(' ')[0] : (user?.email?.split('@')[0] ?? 'You');
  const avatar = bp?.avatarUrl && bp.avatarUrl.length <= 2 ? bp.avatarUrl : '◈';
  return (
    <div className="baksa rs-shell rs-shell--buyer">
      <aside className="rs-sidebar">
        <div className="rs-sidebar-top">
          <div className="rs-role-badge">Buyer</div>
          <p className="rs-brand" style={{fontSize:18}}>{avatar} {displayName}</p>
          <p className="rs-sub">Your gifting space</p>
        </div>
        <nav className="rs-nav">
          <span className="rs-nav-section">My space</span>
          {buyerLinks.map(({ label, href, icon: Icon }) => (
            <Link key={label} href={href} aria-current={active === label ? 'page' : undefined}>
              <Icon size={16} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="rs-sidebar-foot">
          {onSignOut && (
            <button className="rs-signout" onClick={onSignOut}>
              <LogOut size={15} /> Sign out
            </button>
          )}
        </div>
      </aside>
      <div className="rs-main">
        <header className="rs-topbar">
          <h1 className="rs-page-title">{active}</h1>
        </header>
        <div className="rs-content">{children}</div>
      </div>
    </div>
  );
}

function SecureGate({runtime,runtimeLoading,ready,user,workspace,workspaceLoading,workspaceError,retryWorkspace,roles,children}:{runtime?:Runtime;runtimeLoading:boolean;ready:boolean;user:User|null;workspace:Workspace|undefined;workspaceLoading:boolean;workspaceError:unknown;retryWorkspace:()=>void;roles:string[];children:ReactNode}){
  const [,navigate]=useLocation();
  useEffect(()=>{if(ready&&!user&&runtime?.auth)navigate(roles.includes('admin')?`/admin/sign-in`:`/sign-in?returnTo=${encodeURIComponent(window.location.pathname)}`)},[ready,user,runtime?.auth,navigate,roles]);
  if(runtimeLoading)return <main className="bk-formpage"><div className="bk-skeleton"/></main>;
  if(!runtime?.auth)return <main className="bk-formpage"><Seo title="Workspace setup" description="Secure workspace access setup information."/><span className="bk-eyebrow">Private workspace</span><h1>Access is not connected.</h1><p>{runtime?.message||'Supabase authentication is not configured for this marketplace.'}</p><div className="bk-panel"><p>Workspace pages remain protected until the owner connects Supabase and assigns real roles. No demo login or role switch is available.</p><Link className="bk-btn secondary" href="/">Return to the shop</Link></div></main>;
  if(!ready||(!user&&runtime?.auth))return <main className="bk-formpage"><div className="bk-skeleton"/></main>;
  if(workspaceLoading)return <main className="bk-formpage"><div className="bk-skeleton"/></main>;
  if(workspaceError)return <main className="bk-formpage"><Seo title="Workspace unavailable" description="Workspace access could not be confirmed."/><h1>We could not confirm this workspace.</h1><p className="bk-errorbox">{errText(workspaceError)}</p><p>No role or account access is assumed when the service cannot confirm it.</p><button className="bk-btn secondary" onClick={retryWorkspace}>Try again</button></main>;
  if(!roles.some(r=>workspace?.roles.includes(r)))return <main className="bk-formpage"><Seo title="Access unavailable" description="This account does not have the required workspace role."/><h1>This workspace is not available to this account.</h1><p>Access is determined by roles returned from the API workspace, not a public role switch.</p><Link className="bk-btn secondary" href="/">Return to the shop</Link></main>;
  return <>{children}</>;
}
function LoadingError({retry}:{retry:()=>void}){return <div className="bk-formpage"><Seo title="Catalogue unavailable" description="Catalogue data could not be loaded."/><div className="bk-errorbox"><h2>The catalogue is taking a moment.</h2><p>We could not load the current marketplace catalogue. No substitute products have been added.</p><button className="bk-btn secondary" onClick={retry}>Try again</button></div></div>}

export default function BaksaApp(){
  const [path,setLocation]=useLocation();const search=useSearch();const queryClient=useQueryClient();
  const runtimeQuery=useGetRuntime();const runtime=runtimeQuery.data;
  const catalogQuery=useGetCatalog();const catalog=catalogQuery.data;
  const siteQuery=useGetSite();
  const siteDocument=useMemo(()=>siteQuery.data?.document||starterDocument(),[siteQuery.data?.document]);
  const [cart,setCart]=useState<CartItem[]>(()=>readList('baksa-cart',validCart,[]));
  const [sellDraft,setSellDraft]=useState<SellValues>({brand:'',contactName:'',phone:'',craft:'',city:'',state:'',gstRegistered:false,gstin:'',link:''});
  const [saved,setSaved]=useState<string[]>(()=>readList('baksa-wishlist',validString,[]));
  const [bagOpen,setBagOpen]=useState(false);
  const [toast,setToast]=useState('');
  const [user,setUser]=useState<User|null>(null);const [authReady,setAuthReady]=useState(false);
  const authReturn=validReturnPath(new URLSearchParams(search).get('returnTo'))??'/account';
  const previousId=useRef<string|null|undefined>(undefined);
  const supabase=useMemo(()=>runtime?.auth&&runtime.supabaseUrl&&runtime.supabaseAnonKey?sharedSupabase(runtime.supabaseUrl,runtime.supabaseAnonKey):null,[runtime?.auth,runtime?.supabaseUrl,runtime?.supabaseAnonKey]);
  useEffect(()=>{localStorage.setItem('baksa-cart',JSON.stringify(cart))},[cart]);
  useEffect(()=>{localStorage.setItem('baksa-wishlist',JSON.stringify(saved))},[saved]);
  useEffect(()=>{
    if(!supabase){setAuthReady(true);setUser(null);setAuthTokenGetter(null);return;}
    setAuthReady(false);
    setAuthTokenGetter(async()=> (await supabase.auth.getSession()).data.session?.access_token ?? null);
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{const next=session?.user||null;setUser(next);setAuthReady(true);});
    supabase.auth.getSession().then(({data,error})=>{setUser(error?null:data.session?.user||null);setAuthReady(true);});
    return ()=>{subscription.unsubscribe();setAuthTokenGetter(null)};
  },[supabase]);
  useEffect(()=>{const id=user?.id||null;if(previousId.current!==undefined&&id!==previousId.current)void resetAccountQueries(queryClient);previousId.current=id},[user?.id,queryClient]);
  const workspaceQuery=useGetWorkspace({query:{queryKey:[...getGetWorkspaceQueryKey(),user?.id||null],enabled:authReady&&!!user}});
  const workspace=workspaceQuery.data;
  const totalItems=cart.reduce((sum,x)=>sum+x.quantity,0);
  const toggleSave=(id:string)=>setSaved(s=>s.includes(id)?s.filter(x=>x!==id):[...s,id]);
  const addToBag=(id:string,quantity:number)=>{setCart(old=>old.some(x=>x.productId===id)?old.map(x=>x.productId===id?{...x,quantity:x.quantity+quantity}:x):[...old,{productId:id,quantity}]);setToast('Added to your bag');window.setTimeout(()=>setToast(''),2200)};
  const route=path.replace(/\/+$/,'')||'/';
  // Redirect old URLs to their new canonical equivalents
  const REDIRECTS: Record<string,string> = {'/sellwithus':'/sell','/refund-option':'/returns','/sayhello':'/contact','/curated-brands':'/makers','/aboutus':'/about','/blog':'/journal','/order-tracking':'/track','/my-account':'/account','/best-seller':'/shop?sort=best','/new-arrivals':'/shop?sort=new','/gifting-studio/corporate':'/the-gifting-edit','/corporate':'/the-gifting-edit','/academy':'/buzz-lab','/gift-finder':'/home#moods'};
  useEffect(()=>{
    if(REDIRECTS[route]){setLocation(REDIRECTS[route]);return;}
    if(route.startsWith('/blog/')){setLocation('/journal/'+route.slice('/blog/'.length));return;}
    if(route.startsWith('/vendors/')){setLocation('/makers/'+route.slice('/vendors/'.length));return;}
  },[route]);
  let content:ReactNode;
  const catContent=()=>catalogQuery.isError?<LoadingError retry={()=>catalogQuery.refetch()}/>:<main className="bk-formpage"><div className="bk-skeleton"/></main>;
  if(REDIRECTS[route]||route.startsWith('/blog/')||route.startsWith('/vendors/')) content=null;
  else if(siteQuery.isError&&!route.startsWith('/admin')&&route!=='/studio-preview') content=<main className="bk-formpage"><h1>The stories are taking a moment.</h1><p className="bk-errorbox">We could not load the published site content. Your stored content has not been changed or replaced.</p><button className="bk-btn" onClick={()=>void siteQuery.refetch()}>Try again</button></main>;
  else if((route==='/'||route.startsWith('/stories/'))&&!siteQuery.data) content=<main className="bk-formpage" aria-busy="true"><div className="bk-skeleton"/><p>Loading the published stories…</p></main>;
  else if(route==='/') content=null;
  else if(route==='/home') content=<HomePage/>;
  else if(route==='/studio-preview') content=null;
  else if(route.startsWith('/stories/')) content=<StoryPage id={decodeURIComponent(route.slice('/stories/'.length))} document={siteDocument}/>;
  else if(route==='/shop'||route==='/edit') content=catalog? <ShopPage catalog={catalog} saved={saved} toggle={toggleSave}/>:catContent();
  else if(route.startsWith('/shop/mood/')) content=<MoodPage mood={decodeURIComponent(route.slice('/shop/mood/'.length))}/>;
  else if(route==='/gifting-studio') content=<GiftingStudioPage/>;
  else if(route==='/the-gifting-edit') content=<TheGiftingEditPage/>;
  else if(route==='/makers') content=catalog?<MakersPage catalog={catalog}/>:catContent();
  else if(route.startsWith('/makers/')) content=catalog?<MakerPage maker={catalog.makers.find(m=>m.slug===decodeURIComponent(route.slice('/makers/'.length)))} catalog={catalog} saved={saved} toggle={toggleSave}/>:catContent();
  else if(route.startsWith('/products/')) content=catalog?<ProductPage catalog={catalog} product={catalog.products.find(p=>p.slug===decodeURIComponent(route.slice('/products/'.length)))} makers={catalog.makers} saved={saved} toggle={toggleSave} add={addToBag}/>:catContent();
  else if(route==='/journal') content=<JournalPage/>;
  else if(route.startsWith('/journal/')) content=<JournalStoryPage slug={decodeURIComponent(route.slice('/journal/'.length))}/>;
  else if(route==='/dil-se-duniya-tak') content=<DilSeDuniyaTakPage/>;
  else if(route==='/kala-samagam') content=<KalaSamagamPage/>;
  else if(route==='/buzz-lab') content=<BuzzLabPage/>;
  else if(route.startsWith('/buzz-lab/')) content=<BuzzLabClassPage slug={decodeURIComponent(route.slice('/buzz-lab/'.length))}/>;
  else if(route==='/about') content=<AboutPage/>;
  else if(route==='/faqs') content=<FaqsPage/>;
  else if(route==='/contact') content=<ContactPage/>;
  else if(route==='/track') content=<TrackOrderPage/>;
  else if(route==='/shipping') content=<ShippingPage/>;
  else if(route==='/returns') content=<ReturnsPage/>;
  else if(route==='/terms') content=<TermsPage/>;
  else if(route==='/privacy') content=<PrivacyPage/>;
  else if(route==='/cookies') content=<CookiesPage/>;
  else if(route==='/disclaimer') content=<DisclaimerPage/>;
  else if(route==='/wishlist') content=<main className="bk-formpage"><PageHeading id="wishlist" eyebrow="Saved for another day" title="Your wishlist." intro="The pieces you have kept in mind." description="Your saved pieces in this browser."/>{catalog ? <ProductGrid products={catalog.products.filter(p=>saved.includes(p.id))} makers={catalog.makers} saved={saved} toggle={toggleSave}/>:catContent()}</main>;
  else if(route==='/bag') content=catalog?<BagView catalog={catalog} cart={cart} setCart={setCart}/>:catContent();
  else if(route==='/checkout') content=<BagView catalog={catalog||{sample:true,products:[],makers:[]}} cart={cart} setCart={setCart} checkout runtime={runtime}/>;
  else if(route==='/sell') content=<SellPage user={user} v={sellDraft} setV={setSellDraft}/>;
  else if(route==='/reset-password') content=<ResetPasswordPage client={supabase} clientLoading={runtimeQuery.isLoading}/>;
  else if(route==='/sign-in') content=<SignInPage runtime={runtime} runtimeLoading={runtimeQuery.isLoading} client={supabase} user={user} workspace={workspace} returnTo={authReturn}/>;
  else if(route==='/account') content=<SecureGate runtime={runtime} runtimeLoading={runtimeQuery.isLoading} ready={authReady} user={user} workspace={workspace} workspaceLoading={workspaceQuery.isLoading} workspaceError={workspaceQuery.error} retryWorkspace={()=>void workspaceQuery.refetch()} roles={['buyer','maker']}><BuyerShell path={route} workspace={workspace} user={user} onSignOut={async()=>{await supabase?.auth.signOut();setLocation('/')}}><Seo title="Your account" description="Your Baksa Tales account and profile."/><BuyerProfileCard workspace={workspace} user={user} supabase={supabase} setLocation={setLocation}/><BuyerOrderList/></BuyerShell></SecureGate>;
  else if(route==='/maker'||route.startsWith('/maker/')) content=<SecureGate runtime={runtime} runtimeLoading={runtimeQuery.isLoading} ready={authReady} user={user} workspace={workspace} workspaceLoading={workspaceQuery.isLoading} workspaceError={workspaceQuery.error} retryWorkspace={()=>void workspaceQuery.refetch()} roles={['maker']}><MakerArea path={route} workspace={workspace} verifiedUser={!!user?.email_confirmed_at} aiAvailable={!!runtime?.ai} onSignOut={async()=>{await supabase?.auth.signOut();setLocation('/')}}/></SecureGate>;
  else if(route==='/admin/sign-in') content=<main className="bk-formpage" style={{maxWidth:480}}><Seo title="Admin sign in" description="Internal sign in for Baksa Tales administrators."/><span className="bk-eyebrow">Internal only</span><h1>Admin portal.</h1><p>Manage applications, reviews, orders, and platform settings.</p>{runtimeQuery.isLoading?<div className="bk-skeleton"/>:<SignInForm role="admin" runtime={runtime} client={supabase} user={user} workspace={workspace} returnTo="/admin"/>}</main>;
  else if(route==='/admin'||route.startsWith('/admin/')) content=<SecureGate runtime={runtime} runtimeLoading={runtimeQuery.isLoading} ready={authReady} user={user} workspace={workspace} workspaceLoading={workspaceQuery.isLoading} workspaceError={workspaceQuery.error} retryWorkspace={()=>void workspaceQuery.refetch()} roles={['admin']}>{route==='/admin/site'?<SiteStudio verifiedUser={!!user?.email_confirmed_at} aiAvailable={!!runtime?.ai} preview={()=>null} />:<AdminArea path={route} workspace={workspace} catalog={catalog||{sample:true,products:[],makers:[]}} onSignOut={async()=>{await supabase?.auth.signOut();setLocation('/')}}/>}</SecureGate>;
  else content=<main className="bk-formpage"><Seo title="Page not found" description="This Baksa Tales page does not exist."/><span className="bk-eyebrow">A wrong turn</span><h1>This page is not in the baksa.</h1><p>The address may have changed, or the page has not been made available.</p><Link className="bk-btn" href="/">Back to the beginning</Link></main>;
  const isRoleDashboard = route === '/account' || route.startsWith('/maker') || (route.startsWith('/admin') && route !== '/admin/sign-in');
  return <Frame bagCount={totalItems} savedCount={saved.length} onBag={()=>setBagOpen(true)} document={siteDocument} user={user} workspace={workspace} bare={isRoleDashboard}><RouteContent>{content}</RouteContent>{catalog&&<BagDrawer open={bagOpen} close={()=>setBagOpen(false)} catalog={catalog} cart={cart} setCart={setCart} />}{toast&&<div className="bk-toast" role="status">{toast}</div>}</Frame>;
}
