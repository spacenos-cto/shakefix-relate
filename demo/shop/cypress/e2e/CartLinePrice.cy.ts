// Regression test generated from shake #1: a cart line must equal unit price x quantity.
import { getElementByField } from '../../utils/Cypress';
import { CypressFields } from '../../utils/enums/CypressFields';

describe('Cart line price', () => {
  it('shows unit price x quantity for a price with cents (Starsense Explorer, $349.95)', () => {
    cy.intercept('POST', '/api/cart*').as('addToCart');
    cy.visit('/product/66VCHSJNUP');
    getElementByField(CypressFields.ProductAddToCart).click();
    cy.wait('@addToCart');
    cy.location('href').should('match', /\/cart$/);
    getElementByField(CypressFields.ProductPrice).should('contain', '349.95');
    getElementByField(CypressFields.ProductPrice).should('not.contain', '350.95');
  });
});

export {};
