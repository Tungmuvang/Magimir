/**
 * MagiMir Support - Multi-Page Controller
 */

document.addEventListener('DOMContentLoaded', () => {
  const sidebar = document.getElementById('sidebar');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const searchInputField = document.getElementById('search-input-field');

  // Mobile menu toggle safely
  if (mobileMenuBtn && sidebar) {
    mobileMenuBtn.addEventListener('click', () => {
      sidebar.classList.toggle('open');
    });
  }

  // Live Search Filtering on Homepage safely
  if (searchInputField) {
    searchInputField.addEventListener('input', (e) => {
      const query = e.target.value.toLowerCase().trim();
      const cardItems = document.querySelectorAll('.card-item');

      // If on detail page without cards, don't throw, just let search input exist
      if (cardItems.length > 0) {
        cardItems.forEach(card => {
          const titleElem = card.querySelector('.card-title');
          const descElem = card.querySelector('.card-desc');
          const title = titleElem ? titleElem.textContent.toLowerCase() : '';
          const desc = descElem ? descElem.textContent.toLowerCase() : '';

          if (title.includes(query) || desc.includes(query)) {
            card.style.display = 'flex';
          } else {
            card.style.display = 'none';
          }
        });
      }
    });
  }

  // Copy code button handler safely
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.copy-btn');
    if (!btn) return;

    const targetId = btn.getAttribute('data-target');
    const codeElem = document.getElementById(targetId);

    if (codeElem) {
      const textToCopy = codeElem.innerText || codeElem.textContent;
      navigator.clipboard.writeText(textToCopy.trim()).then(() => {
        btn.textContent = 'Đã chép!';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = 'Copy';
          btn.classList.remove('copied');
        }, 2000);
      });
    }
  });

  // Image Lightbox Modal Zoom Feature
  function initImageLightbox() {
    let modal = document.getElementById('image-lightbox-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'image-lightbox-modal';
      modal.className = 'image-lightbox-modal';
      modal.innerHTML = `
        <span class="lightbox-close-btn" aria-label="Đóng">&times;</span>
        <img class="lightbox-modal-img" id="lightbox-modal-img" src="" alt="Ảnh phóng to">
        <div class="lightbox-caption" id="lightbox-caption"></div>
      `;
      document.body.appendChild(modal);
    }

    const modalImg = document.getElementById('lightbox-modal-img');
    const modalCaption = document.getElementById('lightbox-caption');
    const closeBtn = modal.querySelector('.lightbox-close-btn');

    function openLightbox(imgSrc, altText) {
      if (!modalImg) return;
      modalImg.src = imgSrc;
      if (modalCaption) modalCaption.textContent = altText || '';
      modal.classList.add('active');
      document.body.style.overflow = 'hidden';
    }

    function closeLightbox() {
      modal.classList.remove('active');
      document.body.style.overflow = '';
      setTimeout(() => {
        if (modalImg) modalImg.src = '';
      }, 300);
    }

    // Attach click listeners to all detail images
    document.querySelectorAll('.detail-card-container img, .prohibited-box img, .allowed-box img, .main-content img').forEach(img => {
      img.style.cursor = 'zoom-in';
      img.addEventListener('click', (e) => {
        e.preventDefault();
        openLightbox(img.src, img.alt);
      });
    });

    if (closeBtn) closeBtn.addEventListener('click', closeLightbox);
    modal.addEventListener('click', (e) => {
      if (e.target === modal || e.target === modalImg) {
        closeLightbox();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('active')) {
        closeLightbox();
      }
    });
  }

  initImageLightbox();
});
