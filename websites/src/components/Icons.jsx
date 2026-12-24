import React from 'react';

export const Globe = ({ size = 18 }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="10" cy="10" r="8" /><ellipse cx="10" cy="10" rx="3.6" ry="8" /><path d="M2 10h16" /></svg>;
export const Flag = () => <svg aria-hidden="true" width="22" height="15" viewBox="0 0 24 16"><path fill="#fff" d="M0 0h24v16H0z" /><path fill="#00732f" d="M0 0h24v5.4H0z" /><path fill="#000" d="M0 10.6h24V16H0z" /><path fill="#f00" d="M0 0h6v16H0z" /></svg>;
export const Chevron = () => <svg className="chev" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M2 4l4 4 4-4" /></svg>;
export const Check = ({ color = '#00776d' }) => <svg className="check" aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5l4 4 8-9" /></svg>;

const GARMENTS = {
  shirt: 'M12 6h3a3 3 0 006 0h3l8 5-3 7-4-2v14H11V16l-4 2-3-7z', dress: 'M14 2h8l8 5-2 9-4-1 2 19H10l2-19-4 1-2-9z', trousers: 'M10 4h16l2 28h-7l-3-18-3 18H8z',
};
GARMENTS.kandura = GARMENTS.dress;
export const Garment = ({ icon, size = 36, color = '#00bfff' }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 36 36" fill={color}><path d={GARMENTS[icon] || GARMENTS.shirt} /></svg>;

const ARTS = {
  phone: 'M11 2h14a3 3 0 013 3v26a3 3 0 01-3 3H11a3 3 0 01-3-3V5a3 3 0 013-3zm0 5v20h14V7zm3 5l3-2h2l3 2-1 3-1-.5V22h-4v-7.5l-1 .5z', van: 'M2 9h19v5h6l6 6v7h-3.2a4 4 0 01-7.6 0H13.8a4 4 0 01-7.6 0H2zm21 8v3h7l-3-3z',
  shop: 'M4 6h28l3 8a4 4 0 01-4 3v14H5V17a4 4 0 01-4-3zm5 15v10h7V21zm11 0v6h7v-6z', checklist: 'M7 3h22v30H7zm4 7v3h3v-3zm6 0v3h8v-3zm-6 7v3h3v-3zm6 0v3h8v-3zm-6 7v3h3v-3zm6 0v3h8v-3z',
  tag: 'M3 4h14l16 16-13 13L3 17zm7 4a3 3 0 100 6 3 3 0 000-6z', shirt: 'M12 6h3a3 3 0 006 0h3l8 5-3 7-4-2v14H11V16l-4 2-3-7z',
};
const TONES = { sky: ['#00bfff', '#072c5a'], mint: ['#d8f1ed', '#00776d'], navy: ['#072c5a', '#00bfff'], ice: ['#dcf4ff', '#0080d0'], teal: ['#00776d', '#ffffff'], blue: ['#0080d0', '#ffffff'] };
/** The picture of an article: its own, or the drawing chosen for it */
export const Cover = ({ post, size = 120, className = '', eager }) => {
  const [back, front] = TONES[post.tone] || TONES.sky;
  if (post.cover) return <span className={`cover ${className}`}><img src={post.cover} alt="" loading={eager ? 'eager' : 'lazy'} /></span>;
  return <span className={`cover ${className}`} style={{ background: back }}><svg aria-hidden="true" width={size} height={size} viewBox="0 0 36 36" fill={front} fillRule="evenodd"><path d={ARTS[post.art] || ARTS.phone} /></svg></span>;
};
